// Hydra source text ⇄ an editable tree. The text is the truth: every edit builds the new text from
// pieces (a [start, end] slice of the old text, or a new string), and a function whose name lies in a
// kept slice keeps its id — so grid values and modulation routes follow it.
import { parse } from 'acorn';
import type { Def, Defs } from './defs';

export interface Param {
  name: string;
  def: number;
  /** is it in the text, or left to Hydra's default? */
  written: boolean;
  /** its source text */
  text?: string;
  value: number;
  start: number;
  end: number;
  /** a plain number (or an unwritten default): the grid may move it. Anything else is the user's code. */
  knob: boolean;
}
export interface Node {
  id: string;
  name: string;
  def: Def;
  chain: Chain;
  /** position of the name */
  at: number;
  /** the whole call: '.rotate(0.2)' including the line break before it; for a source 'osc(12)' */
  start: number;
  end: number;
  params: Param[];
  /** the chain given as first argument (modulate, add, mask …) */
  child?: Chain;
  nargs: number;
  lastArgEnd: number;
}
export interface Chain { nodes: Node[]; parent?: Node }
export interface Tree { text: string; roots: Chain[]; nodes: Node[] }
export type Piece = string | [number, number];

const numberOf = (n: any): number | undefined =>
  n.type === 'Literal' && typeof n.value === 'number' ? n.value
  : n.type === 'UnaryExpression' && '+-'.includes(n.operator) && typeof n.argument.value === 'number'
    ? (n.operator === '-' ? -1 : 1) * n.argument.value : undefined;

const OPAQUE = /Function|^For|^While|^DoWhile|^Class/; // code that may run any number of times: not on the grid

/** parse text; throws SyntaxError. Ids are empty: see rebuild/retype/fresh. */
function read(text: string, defs: Defs): Tree {
  const comments: { start: number; end: number }[] = [];
  const ast: any = parse(text, {
    ecmaVersion: 'latest', sourceType: 'script', allowAwaitOutsideFunction: true, allowReturnOutsideFunction: true,
    onComment: (_b, _t, start, end) => { comments.push({ start, end }); },
  });
  // same length, comments blanked (line breaks kept)
  const masked = comments.reduce((s, c) => s.slice(0, c.start) + s.slice(c.start, c.end).replace(/[^\n]/g, ' ') + s.slice(c.end), text);
  const nodes: Node[] = [];

  /** where '.name(' begins after the call before it: past closing brackets and that line's trailing comment */
  const segmentStart = (from: number, name: number) => {
    let start = from + masked.slice(from, name).lastIndexOf(')') + 1;
    for (const c of comments) if (c.start >= start && c.end <= name && !text.slice(start, c.start).includes('\n')) start = c.end;
    return start;
  };

  /** a chain of calls: osc(8).rotate(1)… Functions we don't know (an extension that hasn't loaded, or
   *  plain JS) are part of it too, with all their arguments left alone. */
  function chainOf(e: any, parent?: Node): Chain | null {
    const calls: any[] = [];
    while (e.type === 'CallExpression' && e.callee.type === 'MemberExpression' && !e.callee.computed) {
      calls.unshift(e);
      e = e.callee.object;
      while (e.type === 'MemberExpression' && !e.computed) e = e.object; // .hsv.h(): the getter belongs to the call
    }
    if (e.type !== 'CallExpression' || e.callee.type !== 'Identifier') return null;
    calls.unshift(e);
    const rest = calls.slice(1).map((c) => c.callee.property.name);
    const isOut = (name: string) => name === 'out' || (name === 'o' && !defs.method('o'));
    const source = defs.source(e.callee.name);
    // an unknown function is a source if it's drawn, or used as one
    if (!source && !rest.includes('out') && !(parent && (parent.def.type.startsWith('combine') || rest.some((m) => defs.method(m))))) return null;
    const chain: Chain = { nodes: [], parent };
    for (const [k, c] of calls.entries()) {
      let first = k ? c.callee.property : c.callee; // where the name starts
      if (k) for (let m = c.callee.object; m.type === 'MemberExpression'; m = m.object) first = m.property;
      const last = k ? c.callee.property : c.callee;
      if (k && isOut(last.name)) break;
      const at: number = first.start;
      const name = text.slice(at, last.end);
      const def: Def = (k ? defs.method(name) : source) ?? { name, type: 'unknown', inputs: [] };
      const two = def.type.startsWith('combine') ? 1 : 0; // the first argument is another source
      const spread = c.arguments.some((a: any) => a.type === 'SpreadElement');
      const node: Node = {
        id: '', name, def, chain, at,
        start: k ? segmentStart(calls[k - 1].end, at) : c.start, end: c.end,
        nargs: c.arguments.length, lastArgEnd: c.arguments.at(-1)?.end ?? 0, params: [],
      };
      const inputs = def.type === 'unknown' ? c.arguments.map((_: any, i: number) => ({ name: `argument ${i + 1}`, type: '', default: NaN })) : def.inputs;
      node.params = inputs.map((inp: Def['inputs'][number], i: number) => {
        const arg = c.arguments[i + two];
        const value = arg ? numberOf(arg) : inp.default;
        return {
          name: inp.name, def: inp.default, written: !!arg, text: arg && text.slice(arg.start, arg.end), value: value ?? NaN,
          start: arg?.start ?? c.end - 1, end: arg?.end ?? c.end - 1,
          // later arguments need the ones before them, so an unwritten one needs numbers as defaults before it
          knob: inp.type === 'float' && Number.isFinite(value) && Number.isFinite(inp.default) && !spread &&
            (!!arg || (c.arguments.length >= two && def.inputs.slice(0, i).every((q, j) => c.arguments[j + two] || (q.type === 'float' && Number.isFinite(q.default))))),
        };
      });
      chain.nodes.push(node);
      nodes.push(node);
      if ((two || (k && def.type === 'unknown')) && c.arguments[0]) node.child = chainOf(c.arguments[0], node) ?? undefined;
    }
    return chain;
  }

  const roots: Chain[] = [];
  (function walk(n: any) {
    if (!n || typeof n.type !== 'string' || OPAQUE.test(n.type)) return;
    if (n.type === 'CallExpression') { const c = chainOf(n); if (c) { roots.push(c); return; } }
    for (const k in n) for (const c of Array.isArray(n[k]) ? n[k] : [n[k]]) if (c && typeof c === 'object') walk(c);
  })(ast);
  nodes.sort((a, b) => a.at - b.at);
  return { text, roots, nodes };
}

let next = 1;
const label = (t: Tree) => { for (const n of t.nodes) n.id ||= `n${next++}`; return t; };

/** parse text, with the given ids (position of the name → id) or new ones */
export function parseTree(text: string, defs: Defs, ids?: Map<number, string>): Tree {
  const t = read(text, defs);
  for (const n of t.nodes) n.id = ids?.get(n.at) ?? '';
  return label(t);
}

/** the old text's pieces put together as a new tree */
export function rebuild(old: Tree, pieces: Piece[], defs: Defs): Tree {
  let text = '';
  const kept = new Map<number, Node>(); // new position → old node
  const used = new Set<Node>();
  for (const p of pieces) {
    if (typeof p === 'string') { text += p; continue; }
    for (const n of old.nodes)
      if (n.at >= p[0] && n.at + n.name.length <= p[1] && !used.has(n)) { used.add(n); kept.set(text.length + n.at - p[0], n); }
    text += old.text.slice(...p);
  }
  const t = read(text, defs);
  for (const n of t.nodes) { const o = kept.get(n.at); if (o?.name === n.name) n.id = o.id; }
  return label(t);
}

/** text edited by hand: decide which functions are still the same ones. Calls with identical text are
 *  matched in order first (longest common subsequence), then what's left by name between those
 *  anchors, then anything left by identical text or name (moved by cut and paste). */
export function retype(old: Tree, text: string, defs: Defs): Tree {
  const t = read(text, defs);
  const sign = (tr: Tree, n: Node) => tr.text.slice(n.at, n.end);
  const a = old.nodes, b = t.nodes;
  const sa = a.map((n) => sign(old, n)), sb = b.map((n) => sign(t, n));
  const len = Array.from({ length: a.length + 1 }, () => new Int32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--)
    len[i][j] = sa[i] === sb[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  const free = new Set(a.map((_, i) => i));
  const take = (i: number, j: number) => { b[j].id = a[i].id; free.delete(i); };
  const gap = (i0: number, i1: number, j0: number, j1: number) => {
    for (let j = j0, i = i0; j < j1; j++)
      for (let k = i; k < i1; k++) if (a[k].name === b[j].name) { take(k, j); i = k + 1; break; }
  };
  let i = 0, j = 0, gi = 0, gj = 0;
  while (i < a.length && j < b.length) {
    if (sa[i] === sb[j]) { gap(gi, i, gj, j); take(i, j); gi = ++i; gj = ++j; }
    else if (len[i + 1][j] >= len[i][j + 1]) i++; else j++;
  }
  gap(gi, a.length, gj, b.length);
  for (const same of [(x: number, y: number) => sa[x] === sb[y], (x: number, y: number) => a[x].name === b[y].name])
    b.forEach((n, y) => { if (!n.id) for (const x of free) if (same(x, y)) { take(x, y); break; } });
  return label(t);
}

export const edits = {
  insert: (t: Tree, n: Node, code: string): Piece[] => [[0, n.end], code, [n.end, t.text.length]],
  remove: (t: Tree, n: Node): Piece[] => [[0, n.start], [n.end, t.text.length]],
  duplicate: (t: Tree, n: Node): Piece[] => [[0, n.end], t.text.slice(n.start, n.end), [n.end, t.text.length]],
  /** swap two neighbours (a directly before b) */
  swap: (t: Tree, a: Node, b: Node): Piece[] => [[0, a.start], [b.start, b.end], [a.end, b.start], [a.start, a.end], [b.end, t.text.length]],
  replace: (t: Tree, n: Node, code: string): Piece[] => [[0, n.start], code, [n.end, t.text.length]],
};

export const fmt = (v: number) => String(+v.toPrecision(3));

/** the text with other values in it. value() → source text, or undefined to leave a number alone;
 *  off() → leave the whole call out. Arguments skipped on the way are filled with their defaults. */
export function write(t: Tree, value: (n: Node, p: Param) => string | undefined, off: (n: Node) => boolean = () => false): string {
  const out: { start: number; end: number; text: string }[] = [];
  const skipped: Node[] = [];
  for (const n of t.nodes) {
    if (skipped.some((s) => n.at > s.start && n.at < s.end)) continue;
    if (off(n)) { skipped.push(n); out.push({ start: n.start, end: n.end, text: '' }); continue; }
    const vals = n.params.map((p) => (p.knob ? value(n, p) : undefined));
    n.params.forEach((p, i) => { if (p.written && vals[i] !== undefined) out.push({ start: p.start, end: p.end, text: vals[i]! }); });
    const last = n.params.findLastIndex((p, i) => !p.written && vals[i] !== undefined);
    const extra = n.params.slice(0, last + 1).flatMap((p, i) => (p.written ? [] : [vals[i] ?? fmt(p.def)]));
    if (extra.length) {
      const close = n.end - 1;
      const tail = t.text.slice(n.lastArgEnd || close, close).replace(/\/\*[^]*?\*\/|\/\/.*/g, '');
      out.push({ start: close, end: close, text: (n.nargs && !/,\s*$/.test(tail) ? ', ' : '') + extra.join(', ') });
    }
  }
  return out.sort((a, b) => b.start - a.start || b.end - a.end).reduce((s, e) => s.slice(0, e.start) + e.text + s.slice(e.end), t.text);
}
