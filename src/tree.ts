// Hydra source text ⇄ an editable tree. The text is the truth: every edit builds the new text from
// pieces (a [start, end] slice of the old text, or a new string), and a function whose name lies in a
// kept slice keeps its id — so grid values and modulation routes follow it.
import { parse } from 'acorn';
import type { Def, Defs } from './defs';
import { RATES } from './config';
import { MAX_MODS, SHAPES } from './mods';

/** sine(0.18) inside mod(7, sine(0.18)): what moves the number, and how much */
export interface Term { name: string; depth: number; start: number; end: number; /** () => sine(0.18): the modulator is defined further down */ lazy: boolean }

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
  /** the number itself: in mod(7, sine(0.18)) it's the 7 */
  nstart: number;
  nend: number;
  /** the modulation written in the code */
  terms: Term[];
  /** [min, max, kind] written in the code */
  range?: { min: number; max: number; kind: string; start: number; end: number };
  /** mute(…): written, but muted */
  muted?: boolean;
}
/** let sine = lfo('sine', 0.2, 1) */
export interface ModDef {
  name: string;
  start: number;
  end: number;
  /** the whole statement, if it defines nothing else */
  stmt?: [number, number];
  shape?: string;
  args: Param[];
  speed: Param;
  depth: Param;
  nargs: number;
  lastArgEnd: number;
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
  /** where the call itself ends. A bypassed one is in a comment that ends later */
  close: number;
  /** it's written as bypassed: in an `off .name(…)` comment */
  offMark: boolean;
  /** that comment's marks, as places in the text to take out */
  marks: [number, number][];
  params: Param[];
  /** the chain given as first argument (modulate, add, mask …) */
  child?: Chain;
  nargs: number;
  lastArgEnd: number;
}
export interface Chain { nodes: Node[]; parent?: Node }
export interface Tree { text: string; /** text with bypassed calls out of their comments: same length, so places are the same */ code: string; roots: Chain[]; nodes: Node[]; mods: ModDef[] }
export type Piece = string | [number, number];

const numberOf = (n: any): number | undefined =>
  n.type === 'Literal' && typeof n.value === 'number' ? n.value
  : n.type === 'UnaryExpression' && '+-'.includes(n.operator) && typeof n.argument.value === 'number'
    ? (n.operator === '-' ? -1 : 1) * n.argument.value : undefined;

const RESERVED = /^(mod|mute|lfo|time|speed|bpm|mouse|width|height|a|[os]\d)$/;
const OFF = /^[ \t]*\/\*[ \t]*off[ \t]*\*\//;
const OPAQUE = /Function|^For|^While|^DoWhile|^Class/; // code that may run any number of times: not on the grid

/** parse text; throws SyntaxError. Ids are empty: see rebuild/retype/fresh. */
function js(text: string) {
  const comments: { start: number; end: number }[] = [];
  const ast: any = parse(text, {
    ecmaVersion: 'latest', sourceType: 'script', allowAwaitOutsideFunction: true, allowReturnOutsideFunction: true,
    onComment: (_b, _t, start, end) => { comments.push({ start, end }); },
  });
  return { ast, comments };
}
// A bypassed call is really commented out, so it's bypassed in any Hydra. Comments can't nest: inside one,
// comment brackets (its own comments, and calls bypassed inside it) are written with ( ) instead of / /.
const inside = (s: string) => s.replace(/\/\*/g, '(*').replace(/\*\//g, '*)');
const outside = (s: string) => s.replace(/\(\*/g, '/*').replace(/\*\)/g, '*/');
/** take bypassed calls out of their comments, for reading. Same length. */
function unwrap(text: string, skip: Set<number>) {
  const blocks: { start: number; end: number }[] = [];
  let code = text, { ast, comments } = js(text);
  for (;;) {
    const c = comments.find((x) => !skip.has(x.start) && /^\/\*off\s*\./.test(code.slice(x.start, x.end)));
    if (!c) return { code, ast, comments, blocks };
    const next = `${code.slice(0, c.start)}     ${outside(code.slice(c.start + 5, c.end - 2))}  ${code.slice(c.end)}`;
    try { ({ ast, comments } = js(next)); code = next; blocks.push(c); } catch { skip.add(c.start); } // just a comment
  }
}
/** put calls into bypass comments. text: without any */
export function wrap(text: string, calls: { from: number; to: number }[]): string {
  const todo = calls.map((c) => ({ ...c })).sort((a, b) => b.from - a.from); // inner ones first
  todo.forEach(({ from, to }, i) => {
    text = `${text.slice(0, from)}/*off ${inside(text.slice(from, to))}*/${text.slice(to)}`;
    for (const c of todo.slice(i + 1)) c.to += c.to >= to ? 8 : 0;
  });
  return text;
}
function read(text: string, defs: Defs, skip = new Set<number>()): Tree {
  const { code, ast, comments, blocks } = unwrap(text, skip);
  const matched = new Set<number>();
  // same length, comments blanked (line breaks kept)
  const masked = comments.reduce((s, c) => s.slice(0, c.start) + s.slice(c.start, c.end).replace(/[^\n]/g, ' ') + s.slice(c.end), code);
  const nodes: Node[] = [];

  // modulators first: they may be used above the line that defines them
  const found: { name: string; call: any; stmt?: [number, number] }[] = [];
  (function walk(n: any, stmt?: any) {
    if (!n || typeof n.type !== 'string' || OPAQUE.test(n.type)) return;
    const [id, init] = n.type === 'VariableDeclarator' ? [n.id, n.init] : n.type === 'AssignmentExpression' && n.operator === '=' ? [n.left, n.right] : [];
    if (init?.type === 'CallExpression' && init.callee.name === 'lfo') {
      if (id.type !== 'Identifier') throw new SyntaxError('a modulator needs a name of its own: let slow = lfo(…)');
      if (RESERVED.test(id.name) || defs.source(id.name)) throw new SyntaxError(`a modulator can’t be called ${id.name}`);
      if (found.some((f) => f.name === id.name)) throw new SyntaxError(`${id.name} is defined twice`);
      found.push({ name: id.name, call: init, stmt: stmt && [stmt.start, stmt.end] });
    }
    for (const k in n) for (const c of Array.isArray(n[k]) ? n[k] : [n[k]]) if (c && typeof c === 'object')
      walk(c, (n.type === 'VariableDeclaration' && n.declarations.length === 1) || n.type === 'ExpressionStatement' ? n : undefined);
  })(ast);
  const names = new Set([...SHAPES.map((s) => s.name), ...found.map((f) => f.name)]);
  if (names.size > MAX_MODS) throw new SyntaxError(`there’s room for ${MAX_MODS - SHAPES.length} modulators of your own`);

  /** a number, or mod(number, sine(0.18), …) */
  function numberArg(arg: any): Pick<Param, 'value' | 'nstart' | 'nend' | 'terms' | 'muted' | 'range'> | undefined {
    const value = numberOf(arg);
    if (value !== undefined) return { value, nstart: arg.start, nend: arg.end, terms: [] };
    if (arg.type !== 'CallExpression' || !arg.arguments.length) return;
    const c = arg.callee, muted = c.name === 'mute' || (c.type === 'MemberExpression' && !c.computed && c.object.name === 'mod' && c.property.name === 'off'); // mod.off: before 2026-11-30
    if (!muted && c.name !== 'mod') return;
    const [first, ...rest] = arg.arguments, base = numberOf(first);
    if (base === undefined) return;
    const terms: Term[] = [];
    let range: Param['range'];
    const last = rest.at(-1);
    if (last?.type === 'ArrayExpression') {
      rest.pop();
      const [lo, hi, kind, more] = last.elements, min = lo && numberOf(lo), max = hi && numberOf(hi);
      if (min === undefined || max === undefined || !(min < max) || more || (kind && typeof kind.value !== 'string')) return;
      range = { min, max, kind: kind?.value ?? '', start: last.start, end: last.end };
    }
    for (const arg of rest) {
      const lazy = arg.type === 'ArrowFunctionExpression' && !arg.params.length && !arg.async, t = lazy ? arg.body : arg;
      const depth = t.type === 'CallExpression' && names.has(t.callee.name) && t.arguments.length === 1 ? numberOf(t.arguments[0]) : undefined;
      if (depth === undefined) return;
      terms.push({ name: t.callee.name, depth, start: t.start, end: t.end, lazy });
    }
    return { value: base, nstart: first.start, nend: first.end, terms, muted, range };
  }
  const argParam = (name: string, def: number, arg: any, close: number): Param => {
    const v = arg ? numberArg(arg) : undefined;
    const start = arg?.start ?? close - 1, end = arg?.end ?? close - 1;
    return { name, def, written: !!arg, text: arg && text.slice(start, end), value: arg ? v?.value ?? NaN : def, start, end, knob: arg ? !!v : Number.isFinite(def), nstart: v?.nstart ?? start, nend: v?.nend ?? end, terms: v?.terms ?? [], muted: v?.muted, range: v?.range };
  };
  const mods: ModDef[] = found.map(({ name, call, stmt }) => {
    const a = call.arguments;
    if (a.some((x: any) => x.type === 'SpreadElement')) throw new SyntaxError(`lfo(…) can’t use ... (${name})`);
    const i = SHAPES.findIndex((s) => s.name === name);
    const args = [argParam('shape', NaN, a[0], call.end), argParam('speed', i < 0 ? 0.2 : RATES[i], a[1], call.end), argParam('depth', 1, a[2], call.end)];
    return { name, start: call.start, end: call.end, stmt, shape: a[0] && text.slice(a[0].start, a[0].end), args, speed: args[1], depth: args[2], nargs: a.length, lastArgEnd: a.at(-1)?.end ?? 0 };
  });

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
        start: k ? segmentStart(chain.nodes[k - 1].end > calls[k - 1].end ? chain.nodes[k - 1].end : calls[k - 1].end, at) : c.start, end: c.end, close: c.end, offMark: false, marks: [],
        nargs: c.arguments.length, lastArgEnd: c.arguments.at(-1)?.end ?? 0, params: [],
      };
      const block = k ? blocks.find((b) => b.start < at && c.end < b.end && b.start >= node.start && /^\s*\.\s*$/.test(code.slice(b.start, at)) && !code.slice(c.end, b.end).trim()) : undefined;
      const old = k && !block ? OFF.exec(code.slice(c.end)) : null; // .rotate(1)/*off*/: before 2026-11-30
      if (block) {
        matched.add(block.start);
        node.offMark = true;
        node.marks = [[block.start, block.start + (/[ ]/.test(text[block.start + 5]) ? 6 : 5)], [block.end - 2, block.end]];
        node.end = block.end;
      } else if (old) { node.offMark = true; node.end += old[0].length; node.marks = [[c.end, node.end]]; }
      const inputs = def.type === 'unknown' ? c.arguments.map((_: any, i: number) => ({ name: `argument ${i + 1}`, type: '', default: NaN })) : def.inputs;
      node.params = inputs.map((inp: Def['inputs'][number], i: number) => {
        const arg = c.arguments[i + two];
        const q = argParam(inp.name, inp.default, arg, c.end);
        return {
          ...q,
          // later arguments need the ones before them, so an unwritten one needs numbers as defaults before it
          knob: inp.type === 'float' && Number.isFinite(q.value) && Number.isFinite(inp.default) && !spread &&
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
  const loose = blocks.filter((b) => !matched.has(b.start)); // not exactly one call of a chain: just a comment
  if (loose.length) return read(text, defs, new Set([...skip, ...loose.map((b) => b.start)]));
  nodes.sort((a, b) => a.at - b.at);
  return { text, code, roots, nodes, mods };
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

export interface Edit { start: number; end: number; text: string }
/** other values for a call's arguments */
export function argEdits(t: Tree, params: Param[], vals: (string | undefined)[], close: number, nargs: number, lastArgEnd: number): Edit[] {
  const out: Edit[] = [];
    params.forEach((p, i) => { if (p.written && vals[i] !== undefined) out.push({ start: p.start, end: p.end, text: vals[i]! }); });
    const last = params.findLastIndex((p, i) => !p.written && vals[i] !== undefined);
    const extra = params.slice(0, last + 1).flatMap((p, i) => (p.written ? [] : [vals[i] ?? fmt(p.def)]));
    if (extra.length) {
      const at = close - 1;
      const tail = t.code.slice(lastArgEnd || at, at).replace(/\/\*[^]*?\*\/|\/\/.*/g, '');
      out.push({ start: at, end: at, text: (nargs && !/,\s*$/.test(tail) ? ', ' : '') + extra.join(', ') });
    }
  return out;
}

/** the text with other values in it. value() → source text, or undefined to leave a number alone;
 *  off() → leave the whole call out. Arguments skipped on the way are filled with their defaults. */
export function write(t: Tree, value: (n: Node, p: Param) => string | undefined, off: (n: Node) => boolean = () => false, more: Edit[] = []): string {
  const out: Edit[] = [...more];
  const skipped: Node[] = [];
  for (const n of t.nodes) {
    if (skipped.some((s) => n.at > s.start && n.at < s.end)) continue;
    if (off(n)) { skipped.push(n); out.push({ start: n.start, end: n.end, text: '' }); continue; }
    const vals = n.params.map((p) => (p.knob ? value(n, p) : undefined));
    out.push(...argEdits(t, n.params, vals, n.close, n.nargs, n.lastArgEnd));
  }
  const kept = out.filter((e) => !skipped.some((k) => e.start >= k.start && e.end <= k.end && !(e.start === k.start && e.end === k.end)));
  return kept.sort((a, b) => b.start - a.start || b.end - a.end).reduce((s, e) => s.slice(0, e.start) + e.text + s.slice(e.end), t.code);
}
