// The patch being played: the code as a tree, plus what the grid adds to it — moved values, bypasses,
// modulation routes, the selection — and undo. No DOM, no Hydra, no time.
import { MAX_DEPTH, RATE, RATES, START, TAP_DEPTH } from './config';
import { defs } from './defs';
import { MODS } from './mods';
import { edits, fmt, parseTree, rebuild, retype, write, type Chain, type Node, type Param, type Piece, type Tree } from './tree';

export const keyOf = (n: Node, p: Param) => `${n.id}:${p.name}`;
const MARK = '// hydra_grid ';

interface Snapshot { text: string; ids: [number, string][]; moved: [string, number][]; off: string[]; routes: [string, number][]; muted: string[]; sel: string; tag?: string; time?: number }

export class Patch {
  tree!: Tree;
  /** 'id:param' → value set on the grid, not yet in the code */
  moved = new Map<string, number>();
  /** ids of bypassed functions */
  off = new Set<string>();
  /** 'modulator>target' → depth, up to MAX_DEPTH. A target is 'id:param', or 'mod2:speed' / 'mod2:depth' */
  routes = new Map<string, number>();
  /** ids of functions whose modulation is muted */
  muted = new Set<string>();
  /** each modulator's speed (cycles/s) and overall depth (0–1) */
  rates: number[] = [...RATES];
  amounts: number[] = RATES.map(() => 1);
  /** the selected modulator, or -1. With `touched` too: the connection between them. */
  mod = -1;
  private lastDepth = new Map<string, number>(); // a connection switched off and on again keeps its depth
  /** the selected function */
  sel = '';
  /** the selected number ('id:param'; on the modulation page also a modulator's setting) */
  touched = '';
  message = '';
  private undos: Snapshot[] = [];

  constructor(text = START) { this.load(text); }

  // ---- looking
  get text() { return this.tree.text; }
  get canUndo() { return this.undos.length > 0; }
  byId(id: string) { return this.tree.nodes.find((n) => n.id === id); }
  get node() { return this.byId(this.sel); }
  get chain(): Chain | undefined { return this.node?.chain; }
  /** the functions we've gone into, outermost first */
  get path(): Node[] {
    const out: Node[] = [];
    for (let n = this.chain?.parent; n; n = n.chain.parent) out.unshift(n);
    return out;
  }
  find(key: string): { n: Node; p: Param } | undefined {
    const [id, name] = key.split(':');
    const n = this.byId(id), p = n?.params.find((q) => q.name === name);
    return n && p && { n, p };
  }
  base(n: Node, p: Param) { return this.moved.get(keyOf(n, p)) ?? p.value; }
  routed(key: string) { return MODS.some((_, m) => this.routes.has(`${m}>${key}`)); }
  /** the numbers that get a column on the modulation page, in the order they're written */
  columns() {
    return this.tree.nodes.flatMap((n) => n.params
      .filter((p) => p.knob && (p.written || this.moved.has(keyOf(n, p)) || this.routed(keyOf(n, p))))
      .map((p) => ({ key: keyOf(n, p), n, p })))
      .sort((a, b) => a.p.start - b.p.start);
  }

  // ---- whole code
  /** start again from text (as written by save(), or plain Hydra code); throws on a syntax error */
  load(text: string) {
    const lines = text.split('\n');
    const i = lines.findLastIndex((l) => l.startsWith(MARK));
    let state: any = {};
    if (i >= 0) { try { state = JSON.parse(lines[i].slice(MARK.length)); lines.splice(i, 1); } catch { /* not ours: leave it in the code */ } }
    const tree = parseTree(lines.join('\n'), defs);
    // 'rotate#1' = the second rotate; '3' = the fourth function (files saved before 2026-11-29)
    const id = (ref: unknown) => {
      const [name, i] = String(ref).split(':')[0].split('#');
      return i === undefined ? tree.nodes[+name]?.id : tree.nodes.filter((n) => n.name === name)[+i]?.id;
    };
    const key = (ref: string) => (/^mod\d/.test(ref) ? ref : id(ref) && `${id(ref)}:${ref.split(':')[1]}`);
    this.tree = tree;
    this.moved = new Map(); this.off = new Set(); this.routes = new Map(); this.muted = new Set(); this.undos = []; this.touched = ''; this.message = '';
    for (const [k, v] of state.moved ?? []) { const x = key(k); if (x && Number.isFinite(v)) this.moved.set(x, v); }
    for (const k of state.off ?? []) { const x = id(k); if (x) this.off.add(x); }
    for (const k of state.muted ?? []) { const x = id(k); if (x) this.muted.add(x); }
    for (const [k, v] of state.routes ?? []) { const [m, d] = String(k).split('>'); const x = key(d ?? ''); if (x && MODS[+m] && v > 0) this.routes.set(`${m}>${x}`, [0, 0.06, 0.18, 0.5][v] ?? Math.min(v, MAX_DEPTH)); } // whole numbers: levels, before 2026-11-29
    const num = (v: unknown, or: number, a: number, b: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : or);
    this.rates = RATES.map((r, m) => num(state.rates?.[m] ?? [0.05, 0.2, 0.6, 2][state.speeds?.[m]], r, RATE[0], RATE[1]));
    this.amounts = RATES.map((_, m) => num(state.amounts?.[m], 1, 0, 1));
    this.mod = -1;
    this.lastDepth.clear();
    this.sel = '';
    this.tidy();
  }
  /** everything as text: the code, with the grid's state in a comment at the end (still valid Hydra) */
  save(): string {
    const ref = (k: string) => { const [id, p] = k.split(':'); const n = this.byId(id); const r = n && `${n.name}#${this.tree.nodes.filter((m) => m.name === n.name).indexOf(n)}`; return !r ? k : p ? `${r}:${p}` : r; };
    const state = {
      moved: [...this.moved].map(([k, v]) => [ref(k), v]),
      off: [...this.off].map((id) => ref(id)),
      routes: [...this.routes].map(([k, v]) => [`${k.split('>')[0]}>${ref(k.split('>')[1])}`, v]),
      muted: [...this.muted].map((id) => ref(id)),
      rates: this.rates,
      amounts: this.amounts,
    };
    return `${this.text.replace(/\n$/, '')}\n${MARK}${JSON.stringify(state)}\n`;
  }
  /** code typed in the editor; throws on a syntax error. A number you retyped wins over the grid's. */
  type(text: string) {
    if (text === this.text) return;
    const old = this.tree;
    const t = retype(old, text, defs);
    this.remember();
    for (const n of t.nodes) {
      const o = old.nodes.find((m) => m.id === n.id);
      if (o) n.params.forEach((p, i) => { if (p.text !== o.params[i]?.text) this.moved.delete(keyOf(n, p)); });
    }
    this.tree = t;
    this.tidy();
  }
  private ready = () => ({ value: (n: Node, p: Param) => { const v = this.moved.get(keyOf(n, p)); return v === undefined ? undefined : fmt(v); } });
  /** write the grid's values into the code */
  capture() {
    const done = this.moved.size;
    if (done) {
      const t = parseTree(write(this.tree, this.ready().value), defs);
      t.nodes.forEach((n, i) => { n.id = this.tree.nodes[i].id; }); // values never change the order of calls
      this.remember();
      this.tree = t;
      this.moved.clear();
    }
    this.message = done ? `captured ${done} value${done === 1 ? '' : 's'}` : 'the code already has every value';
    if (this.off.size) this.message += ` (${this.off.size} bypassed, still in the code)`;
  }
  /** what you see, as plain code: values written, bypassed calls left out, no modulation */
  seen() { return write(this.tree, this.ready().value, (n) => this.off.has(n.id)); }
  /** what Hydra runs: every number becomes $('id:param') */
  running() { return write(this.tree, (n, p) => `$('${keyOf(n, p)}')`, (n) => this.off.has(n.id)); }

  /** the known functions changed (an extension loaded): read the same code again */
  refresh() {
    this.tree = parseTree(this.text, defs, new Map(this.tree.nodes.map((n) => [n.at, n.id])));
    this.tidy();
  }

  // ---- edits
  set(n: Node, p: Param, v: number) { this.moved.set(keyOf(n, p), v); this.touched = keyOf(n, p); }
  select(n: Node | undefined) { if (!n) return; if (n.id !== this.sel) this.touched = ''; this.sel = n.id; }
  selectAt(pos: number) { // the innermost function around a place in the text
    this.select(this.tree.nodes.filter((n) => n.at <= pos && pos <= n.end || (n.start < pos && pos <= n.end)).sort((a, b) => (a.end - a.start) - (b.end - b.start))[0]);
    const n = this.node, p = n?.params.find((q) => q.knob && q.written && q.start <= pos && pos <= q.end);
    this.touched = n && p ? keyOf(n, p) : '';
  }
  // modulation: select a modulator, a number, or the connection between them
  selectNumber(key: string) { this.select(this.find(key)?.n); this.touched = key; this.mod = -1; }
  selectMod(m: number) { this.mod = m; this.touched = ''; }
  selectRoute(m: number, key: string) { this.select(this.find(key)?.n); this.mod = m; this.touched = key; }
  depth(m: number, key: string) { return this.routes.get(`${m}>${key}`) ?? 0; }
  /** what a modulator moves */
  targets(m: number) { return [...this.routes.keys()].filter((k) => k.startsWith(`${m}>`)).map((k) => k.slice(k.indexOf('>') + 1)); }
  /** remember the state for undo. Changes with the same tag in quick succession count as one. */
  checkpoint(tag?: string, time = 0) {
    const last = this.undos.at(-1);
    if (tag && last?.tag === tag && time - last.time! < 1000) { last.time = time; return; }
    this.remember();
    Object.assign(this.undos.at(-1)!, { tag, time });
  }
  /** connect at a depth; 0 disconnects */
  setDepth(m: number, key: string, depth: number) { if (depth > 0) this.route(m, key, depth); else this.routes.delete(`${m}>${key}`); }
  route(m: number, key: string, depth: number) { this.routes.set(`${m}>${key}`, depth); }
  toggleRoute(m: number, key: string) {
    const k = `${m}>${key}`, d = this.routes.get(k);
    if (d) { this.lastDepth.set(k, d); this.routes.delete(k); } else this.routes.set(k, this.lastDepth.get(k) ?? TAP_DEPTH);
  }
  /** disconnect one connection, all of a modulator's (key ''), or all of a number's (m -1) */
  disconnect(m: number, key: string, remember = true) {
    if (m < 0 && !key) return;
    const hit = [...this.routes.keys()].filter((k) => (m < 0 || k.startsWith(`${m}>`)) && (!key || k.endsWith(`>${key}`)));
    if (!hit.length) return;
    if (remember) this.remember();
    for (const k of hit) this.routes.delete(k);
  }
  insert(code: string) {
    const n = this.node;
    if (!n) return this.say('no Hydra function selected');
    const at = n.end;
    this.change(edits.insert(this.tree, n, code));
    this.select(this.tree.nodes.find((m) => m.start === at && m.chain.nodes.includes(m)));
  }
  duplicate() {
    const n = this.movable('duplicated');
    if (!n) return;
    const old = this.tree, at = n.end, size = n.end - n.start;
    const a = old.nodes.filter((m) => m.at >= n.start && m.at < n.end);
    this.change(edits.duplicate(old, n));
    const b = this.tree.nodes.filter((m) => m.at >= at && m.at < at + size);
    a.forEach((m, i) => { // the copy starts with the values you see
      for (const p of m.params) { const v = this.moved.get(keyOf(m, p)); if (v !== undefined) this.moved.set(keyOf(b[i], p), v); }
      if (m !== n && this.off.has(m.id)) this.off.add(b[i].id);
    });
    this.select(b[0]);
  }
  remove() {
    const n = this.movable('deleted: replace it');
    if (!n) return;
    const before = n.chain.nodes[n.chain.nodes.indexOf(n) - 1].id;
    this.change(edits.remove(this.tree, n));
    this.sel = before;
    this.tidy();
  }
  shift(dir: -1 | 1) {
    const n = this.movable('moved');
    if (!n) return;
    const c = n.chain.nodes, i = c.indexOf(n), other = c[i + dir];
    if (!other || i + dir === 0) return this.say(dir < 0 ? 'already first' : 'already last');
    this.change(edits.swap(this.tree, dir < 0 ? other : n, dir < 0 ? n : other));
  }
  bypass() {
    const n = this.movable('bypassed');
    if (!n) return;
    this.remember();
    if (!this.off.delete(n.id)) this.off.add(n.id);
  }
  replaceSource(code: string) {
    const s = this.chain?.nodes[0];
    if (!s) return this.say('no Hydra function selected');
    this.change(edits.replace(this.tree, s, code));
    this.select(this.tree.nodes.find((m) => m.start === s.start && m.chain.nodes[0] === m));
  }
  clearRoutes() { if (!this.routes.size) return; this.remember(); this.routes.clear(); }
  undo() {
    const s = this.undos.pop();
    if (!s) return this.say('nothing to undo');
    this.tree = parseTree(s.text, defs, new Map(s.ids));
    this.moved = new Map(s.moved); this.off = new Set(s.off); this.routes = new Map(s.routes); this.muted = new Set(s.muted); this.sel = s.sel;
    this.tidy();
    this.say('undone');
  }

  // ---- inside
  private say(m: string) { this.message = m; }
  private movable(what: string) {
    const n = this.node;
    if (!n) { this.say('no Hydra function selected'); return; }
    if (n.chain.nodes[0] === n) { this.say(`a source can’t be ${what}`); return; }
    return n;
  }
  private change(pieces: Piece[]) {
    const t = rebuild(this.tree, pieces, defs);
    this.remember();
    this.tree = t;
    this.tidy();
  }
  private remember() {
    this.undos.push({ text: this.text, ids: this.tree.nodes.map((n): [number, string] => [n.at, n.id]), moved: [...this.moved], off: [...this.off], routes: [...this.routes], muted: [...this.muted], sel: this.sel });
    if (this.undos.length > 200) this.undos.shift();
  }
  private tidy() { // forget what belonged to functions that are gone
    // an unknown function may become known when its extension loads: keep what belongs to it
    const knob = (k: string) => /^mod\d/.test(k) || !!this.find(k)?.p.knob || this.byId(k.split(':')[0])?.def.type === 'unknown';
    for (const k of this.moved.keys()) if (!knob(k)) this.moved.delete(k);
    for (const k of this.routes.keys()) if (!knob(k.slice(k.indexOf('>') + 1))) this.routes.delete(k);
    for (const id of this.muted) if (!this.byId(id)) this.muted.delete(id);
    for (const id of this.off) if (!this.byId(id)) this.off.delete(id);
    if (!this.node) this.sel = this.tree.roots[0]?.nodes[0]?.id ?? '';
    if (!/^mod\d/.test(this.touched) && !this.find(this.touched)) this.touched = '';
  }
}
