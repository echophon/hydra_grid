// The patch being played: the code as a tree, plus what the grid adds to it — moved values, bypasses,
// modulation routes, the selection — and undo. No DOM, no Hydra, no time.
import { MAX_DEPTH, RATE, START, TAP_DEPTH } from './config';
import { defs } from './defs';
import { withLib, withoutLib } from './portable';
import { spanOf, timed } from './ranges';
import { modsOf, SHAPES, type Mod } from './mods';
import { argEdits, edits, fmt, parseTree, rebuild, retype, wrap, write, type Chain, type Node, type Param, type Piece, type Tree } from './tree';

export const keyOf = (n: Node, p: Param) => `${n.id}:${p.name}`;
const MARK = '// hydra_grid ';

interface Snapshot { text: string; ids: [number, string][]; moved: [string, number][]; off: string[]; routes: [string, number][]; muted: string[]; rates: number[]; amounts: number[]; sel: string; tag?: string; time?: number }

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
  rates: number[] = [];
  amounts: number[] = [];
  /** the modulators: the built-in ones, then the code's own */
  mods: Mod[] = [];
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
  routed(key: string) { return this.mods.some((_, m) => this.routes.has(`${m}>${key}`)); }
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
    this.mods = modsOf(tree.mods);
    this.fromText();
    this.undos = []; this.touched = ''; this.message = '';
    for (const [k, v] of state.moved ?? []) { const x = key(k); if (x && Number.isFinite(v)) this.moved.set(x, v); }
    for (const k of state.off ?? []) { const x = id(k); if (x) this.off.add(x); }
    for (const k of state.muted ?? []) { const x = id(k); if (x) this.muted.add(x); }
    for (const k of state.on ?? []) { const x = id(k); if (x) this.off.delete(x); }
    for (const k of state.unmuted ?? []) { const x = id(k); if (x) this.muted.delete(x); }
    const place = (name: string) => (/^\d+$/.test(name) ? +name : this.mods.findIndex((m) => m.name === name)); // numbers: before modulators were in the code
    for (const [k, v] of state.routes ?? []) {
      const [from, d] = String(k).split('>'), m = place(from);
      const to = /^~/.test(d ?? '') ? ((i) => (i < 0 ? undefined : `mod${i}:${d.split(':')[1]}`))(place(d.slice(1).split(':')[0])) : key(d ?? '');
      if (!to || !this.mods[m] || !Number.isFinite(v)) continue;
      const depth = v > MAX_DEPTH && !state.signed ? [0, 0.06, 0.18, 0.5][v] ?? MAX_DEPTH : v; // whole numbers: levels, before 2026-11-29
      this.route(m, to, depth); // 0 switches off what the code says
    }
    const num = (v: unknown, or: number, a: number, b: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : or);
    this.mods.forEach((_, m) => {
      const own = (state.mods ?? []).find((x: any) => x?.[0] === this.mods[m].name);
      this.rates[m] = num(own?.[1] ?? state.rates?.[m] ?? [0.05, 0.2, 0.6, 2][state.speeds?.[m]], this.rates[m], RATE[0], RATE[1]);
      this.amounts[m] = num(own?.[2] ?? state.amounts?.[m], this.amounts[m], 0, 1);
    });
    this.mod = -1;
    this.lastDepth.clear();
    this.sel = '';
    this.tidy();
  }
  /** everything as text: the code, with the grid's state in a comment at the end (still valid Hydra) */
  save(): string {
    const ref = (k: string) => { const [id, p] = k.split(':'); const n = this.byId(id); const r = n && `${n.name}#${this.tree.nodes.filter((m) => m.name === n.name).indexOf(n)}`; return !r ? k : p ? `${r}:${p}` : r; };
    const to = (k: string) => (/^mod\d/.test(k) ? `~${this.mods[parseInt(k.slice(3))].name}:${k.split(':')[1]}` : ref(k));
    const without = (a: Iterable<string>, b: Set<string>) => [...a].filter((x) => !b.has(x)).map(ref);
    const text = this.written();
    const state: Record<string, unknown[] | boolean> = {
      moved: [...this.moved].map(([k, v]) => [ref(k), v]),
      off: without(this.off, text.off), on: without(text.off, this.off),
      muted: without(this.muted, text.muted), unmuted: without(text.muted, this.muted),
      routes: [...new Set([...this.routes.keys(), ...text.routes.keys()])].filter((k) => (this.routes.get(k) ?? 0) !== (text.routes.get(k) ?? 0) || this.unknown(k.slice(k.indexOf('>') + 1)))
        .map((k) => { const i = k.indexOf('>'); return [`${this.mods[+k.slice(0, i)].name}>${to(k.slice(i + 1))}`, this.routes.get(k) ?? 0]; }),
      mods: this.mods.flatMap((m, i) => (this.rates[i] !== m.rate || this.amounts[i] !== m.amount ? [[m.name, this.rates[i], this.amounts[i]]] : [])),
    };
    for (const k in state) if (!(state[k] as unknown[]).length) delete state[k];
    if (!Object.keys(state).length) return this.text; // the code says everything
    state.signed = true;
    return `${this.text.replace(/\n$/, '')}\n${MARK}${JSON.stringify(state)}\n`;
  }
  /** code typed in the editor; throws on a syntax error. A number you retyped wins over the grid's. */
  type(text: string) {
    if (text === this.text) return;
    const old = this.tree;
    const t = retype(old, text, defs);
    this.remember();
    this.tree = t;
    this.adopt(old);
    this.tidy();
  }
  // ---- the code's own modulation, and how the grid's differs from it
  /** everything that can be modulated: the code's numbers, and the modulators' own settings */
  private sites(t = this.tree, mods = this.mods) {
    return [
      ...t.nodes.flatMap((n) => n.params.filter((p) => p.knob).map((p) => ({ key: keyOf(n, p), p }))),
      ...mods.flatMap((m, i) => (m.def ? [m.def.speed, m.def.depth].filter((p) => p.knob).map((p) => ({ key: `mod${i}:${p.name}`, p })) : [])),
    ];
  }
  private depths(p: Param) {
    const out = new Map<number, number>();
    for (const t of p.terms) { const m = this.mods.findIndex((x) => x.name === t.name); out.set(m, (out.get(m) ?? 0) + t.depth); }
    return out;
  }
  private written() {
    const routes = new Map<string, number>();
    for (const { key, p } of this.sites()) for (const [m, d] of this.depths(p)) if (d) routes.set(`${m}>${key}`, d);
    const ids = (f: (n: Node) => boolean) => new Set(this.tree.nodes.filter(f).map((n) => n.id));
    return { routes, off: ids((n) => n.offMark), muted: ids((n) => n.params.some((p) => p.muted)) };
  }
  /** play exactly what the code says */
  private fromText() {
    Object.assign(this, this.written());
    this.moved = new Map();
    this.rates = this.mods.map((m) => m.rate);
    this.amounts = this.mods.map((m) => m.amount);
  }
  /** is this number's modulation different from what the code says? */
  waiting(key: string, p: Param) {
    const d = this.depths(p), id = key.split(':')[0];
    return this.mods.some((_, m) => this.depth(m, key) !== (d.get(m) ?? 0)) || (p.terms.length > 0 && !!p.muted !== this.muted.has(id));
  }
  private unknown(key: string) { return this.byId(key.split(':')[0])?.def.type === 'unknown'; }
  /** the tree was replaced: what's new, or was retyped, is taken from the code; the rest stays as the grid has it */
  private adopt(old: Tree) {
    const was = this.mods;
    this.mods = modsOf(this.tree.mods);
    const to = was.map((m) => this.mods.findIndex((x) => x.name === m.name));
    const moveKey = (k: string) => k.replace(/^mod(\d+)/, (_, i) => `mod${to[+i]}`);
    const moveRoute = (k: string) => { const i = k.indexOf('>'); return `${to[+k.slice(0, i)]}>${moveKey(k.slice(i + 1))}`; };
    this.routes = new Map([...this.routes].map(([k, d]): [string, number] => [moveRoute(k), d]).filter(([k]) => !k.includes('-1')));
    this.lastDepth = new Map([...this.lastDepth].map(([k, d]) => [moveRoute(k), d]));
    if (this.mod >= 0) this.mod = to[this.mod];
    this.touched = moveKey(this.touched);
    const [rates, amounts] = [this.rates, this.amounts];
    const keep = (m: Mod, what: 'rate' | 'amount', now: number[]) => { const arg = (x: Mod) => x.def?.[what === 'rate' ? 'speed' : 'depth'], o = was.findIndex((x) => x.name === m.name); return o >= 0 && was[o][what] === m[what] && (!arg(m)?.written || arg(was[o])?.written) ? now[o] : m[what]; };
    this.rates = this.mods.map((m) => keep(m, 'rate', rates));
    this.amounts = this.mods.map((m) => keep(m, 'amount', amounts));

    const terms = (p: Param) => p.terms.map((t) => `${t.name} ${t.depth}`).join();
    const before = new Map(this.sites(old, was).map((s) => [moveKey(s.key), s.p]));
    for (const { key, p } of this.sites()) {
      const o = before.get(key);
      if (o && this.num(old, o) !== this.num(this.tree, p)) this.moved.delete(key);
      if (o ? terms(o) === terms(p) : !p.terms.length) continue;
      if (!o && !/^mod/.test(key) && this.routesOf(key).length) { // an unknown function's, from before its extension loaded
        for (const k of this.routesOf(key)) if (!this.routes.get(k)) this.routes.delete(k);
        continue;
      }
      for (const k of this.routesOf(key)) this.routes.delete(k);
      for (const [m, d] of this.depths(p)) if (d) this.route(m, key, d);
    }
    for (const key of before.keys()) if (/^mod/.test(key) && before.get(key)!.terms.length && !this.sites().some((s) => s.key === key)) for (const k of this.routesOf(key)) this.routes.delete(k); // its line was deleted
    const oldNodes = new Map(old.nodes.map((n) => [n.id, n])), mute = (n?: Node) => !!n?.params.some((p) => p.muted);
    for (const n of this.tree.nodes) {
      const o = oldNodes.get(n.id);
      if (n.offMark !== !!o?.offMark) this.off[n.offMark ? 'add' : 'delete'](n.id);
      if (mute(n) !== mute(o)) this.muted[mute(n) ? 'add' : 'delete'](n.id);
    }
  }
  private num(t: Tree, p: Param) { return p.written ? t.text.slice(p.nstart, p.nend) : ''; }
  private routesOf(key: string) { return [...this.routes.keys()].filter((k) => k.endsWith(`>${key}`)); }
  /** a number and what moves it, as code. at: what's defined before it */
  private site(key: string, num: string, defined: (m: number) => boolean, node?: { n: Node; p: Param }, muted = false) {
    const terms = this.mods.flatMap((m, i) => (this.depth(i, key) ? [`${defined(i) ? '' : '() => '}${m.name}(${fmt(this.depth(i, key))})`] : []));
    if (!terms.length && !(node && this.needsSync(node.n, node.p))) return num;
    return `${muted && terms.length ? 'mute' : 'mod'}(${[num, ...terms, ...(node ? [this.rangeText(node.n, node.p)] : [])].join(', ')})`;
  }
  /** osc multiplies its speed by its frequency: if that moves, the speed has to make up for it */
  private needsSync(n: Node, p: Param) { return n.def.name === 'osc' && p === n.params[1] && p.knob && n.params[0].knob && this.routed(keyOf(n, n.params[0])); }
  private kind(n: Node, p: Param) { return this.needsSync(n, p) ? 'sync' : timed(n, p) ? 'speed' : spanOf(n, p)[2] ? 'log' : ''; }
  private rangeText(n: Node, p: Param) {
    const [a, b] = spanOf(n, p), kind = this.kind(n, p), num = (v: number) => String(+v.toPrecision(5));
    return `[${num(a)}, ${num(b)}${kind ? `, '${kind}'` : ''}]`;
  }
  private was: { key: string; text: string } = { key: '', text: '' };
  /** everything as code that plays anywhere: values, modulation and its definitions, modulators, mutes and bypasses */
  baked(): string {
    const key = `${this.save()}\n${defs.version}`;
    if (this.was.key !== key) this.was = { key, text: this.bake() };
    return this.was.text;
  }
  private bake(): string {
    const code = withoutLib(this.tree.code), lines: string[] = [];
    const edits = this.tree.nodes.flatMap((n) => n.marks.map(([start, end]) => ({ start, end, text: '' })));
    this.mods.forEach((m, i) => {
      const keys = [`mod${i}:speed`, `mod${i}:depth`], now = [this.rates[i], this.amounts[i]], base = [m.rate, m.amount];
      const changed = [0, 1].filter((w) => fmt(now[w]) !== fmt(base[w]));
      const before = (j: number) => { const d = this.mods[j].def; return m.def ? !d || d.start < m.def.start : !d && j < i; };
      if (m.def) {
        const d = m.def;
        const vals = d.args.map((p, a) => {
          const w = a - 1;
          if (w < 0 || !p.knob || !(changed.includes(w) || this.waiting(keys[w], p) || this.unready(p, before))) return undefined;
          return this.site(keys[w], changed.includes(w) ? fmt(now[w]) : this.num(this.tree, p) || fmt(p.value), before);
        });
        const full = d.args.map((p, a) => {
          if (a) return vals[a];
          // left out, it's the modulator's own name: which plain Hydra can't know
          return !p.written && (this.shapeOf(m) !== 'sine' || vals.some((v) => v !== undefined)) ? `'${this.shapeOf(m)}'` : undefined;
        });
        if (!d.speed.written && full[1] === undefined && fmt(d.speed.value) !== '0.2') full[1] = fmt(now[0]);
        if (full[1] !== undefined && !d.args[0].written) full[0] = `'${this.shapeOf(m)}'`;
        edits.push(...argEdits(this.tree, d.args, full, d.end, d.nargs, d.lastArgEnd));
      } else if (this.targets(i).length || keys.some((k) => this.routed(k)) || changed.length || new RegExp(`(?<![\\w$.])${m.name}\\s*\\(`).test(code)) {
        const speed = this.site(keys[0], fmt(now[0]), before), depth = this.site(keys[1], fmt(now[1]), before);
        lines.push(`let ${m.name} = lfo('${m.name}', ${speed}${depth === '1' ? '' : `, ${depth}`})`);
      }
    });
    let out = write(this.tree, (n, p) => {
      const key = keyOf(n, p), v = this.moved.get(key), before = (j: number) => !this.mods[j].def || this.mods[j].def!.start < n.at;
      const modded = this.routed(key) || this.needsSync(n, p);
      const redo = this.waiting(key, p) || (modded ? !p.range || p.range.kind !== this.kind(n, p) : p.range?.kind === 'sync') || this.unready(p, before) || this.oldMute(p);
      if (v === undefined && !redo) return;
      const num = v !== undefined ? fmt(v) : this.num(this.tree, p) || fmt(p.value);
      if (!redo && p.written) return p.text!.slice(0, p.nstart - p.start) + num + p.text!.slice(p.nend - p.start); // only the number
      return this.site(key, num, before, { n, p }, this.muted.has(n.id));
    }, undefined, edits);
    // a line break doesn't end the statement if what follows could continue it
    if (lines.length) out = `${lines.join('\n')}${/^\s*[([`+\-/]/.test(out) ? ';' : ''}\n${this.tree.mods.length ? '' : '\n'}${out}`;
    const t = parseTree(out, defs);
    const calls = t.nodes.flatMap((n, i) => (this.off.has(this.tree.nodes[i].id) ? [{ from: out.lastIndexOf('.', n.at), to: n.close }] : []));
    return withLib(wrap(out, calls));
  }
  private unready(p: Param, defined: (m: number) => boolean) { return p.terms.some((t) => !t.lazy && !defined(this.mods.findIndex((m) => m.name === t.name))); }
  private oldMute(p: Param) { return !!p.muted && p.text!.startsWith('mod'); }
  /** write everything the grid has changed into the code */
  capture() {
    const text = this.written(), next = this.baked();
    const count = { value: this.moved.size, connection: 0, modulator: 0, mute: 0, bypass: 0 };
    for (const k of new Set([...this.routes.keys(), ...text.routes.keys()])) if (!this.unknown(k.slice(k.indexOf('>') + 1)) && (this.routes.get(k) ?? 0) !== (text.routes.get(k) ?? 0)) count.connection++;
    for (const n of this.tree.nodes) {
      if (this.off.has(n.id) !== n.offMark) count.bypass++;
      if (this.muted.has(n.id) !== text.muted.has(n.id) && n.params.some((p) => this.routed(keyOf(n, p)))) count.mute++;
    }
    this.mods.forEach((m, i) => {
      const used = this.targets(i).length > 0 || ['speed', 'depth'].some((w) => this.routed(`mod${i}:${w}`));
      if (fmt(this.rates[i]) !== fmt(m.rate) || fmt(this.amounts[i]) !== fmt(m.amount) || (used && !m.def)) count.modulator++;
    });
    const done = Object.entries(count).filter(([, n]) => n).map(([what, n]) => `${n} ${what}${n === 1 ? '' : what === 'bypass' ? 'es' : 's'}`);
    if (next !== this.text || done.length) {
      const t = parseTree(next, defs);
      t.nodes.forEach((n, i) => { n.id = this.tree.nodes[i].id; }); // the order of calls never changes
      this.remember();
      const kept = [...this.routes].filter(([k]) => this.unknown(k.slice(k.indexOf('>') + 1)));
      const changed = next !== this.text;
      this.tree = t;
      this.mods = modsOf(t.mods);
      this.fromText();
      for (const [k, d] of kept) this.routes.set(k, d);
      this.message = done.length ? `captured ${done.join(', ')}` : changed ? 'the code now plays in any Hydra' : 'the code already has everything';
    } else this.message = 'the code already has everything';
  }
  private shapeOf(m: Mod) { return SHAPES.some((s) => s.name === m.name) ? m.name : 'sine'; }
  /** what Hydra runs: every number becomes $('id:param'), and lfo(…) says who it is */
  running() {
    return write(this.tree, (n, p) => `$('${keyOf(n, p)}')`, (n) => this.off.has(n.id), this.tree.mods.map((d) => ({
      start: d.start, end: d.end, text: `$lfo('${d.name}', ${d.shape ?? 'undefined'}, ${[d.speed, d.depth].map((p) => (p.knob ? 'undefined' : p.text)).join(', ')})`,
    })));
  }

  /** the known functions changed (an extension loaded): read the same code again */
  refresh() {
    const old = this.tree;
    this.tree = parseTree(this.text, defs, new Map(old.nodes.map((n) => [n.at, n.id])));
    this.adopt(old);
    this.tidy();
  }

  // ---- edits
  set(n: Node, p: Param, v: number) { this.moved.set(keyOf(n, p), v); this.touched = keyOf(n, p); }
  select(n: Node | undefined) { if (!n) return; if (n.id !== this.sel) this.touched = ''; this.sel = n.id; }
  selectAt(pos: number) { // the innermost function around a place in the text
    this.select(this.tree.nodes.filter((n) => n.at <= pos && pos <= n.end || (n.start < pos && pos <= n.end)).sort((a, b) => (a.end - a.start) - (b.end - b.start))[0]);
    const inMod = this.tree.mods.find((d) => (d.stmt?.[0] ?? d.start) <= pos && pos <= d.end);
    if (inMod) { this.mod = this.mods.findIndex((m) => m.name === inMod.name); this.touched = ''; return; }
    this.mod = -1;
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
  setDepth(m: number, key: string, depth: number) { if (depth) this.route(m, key, depth); else this.routes.delete(`${m}>${key}`); }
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
    a.forEach((m, i) => { // the copy starts with the values and the modulation you see
      for (const p of m.params) { const v = this.moved.get(keyOf(m, p)); if (v !== undefined) this.moved.set(keyOf(b[i], p), v); }
      for (const p of m.params) {
        const from = keyOf(m, p), to = keyOf(b[i], p);
        for (const k of this.routesOf(to)) this.routes.delete(k);
        for (const k of this.routesOf(from)) this.routes.set(k.slice(0, k.indexOf('>') + 1) + to, this.routes.get(k)!);
      }
      this.off[m !== n && this.off.has(m.id) ? 'add' : 'delete'](b[i].id);
      this.muted[this.muted.has(m.id) ? 'add' : 'delete'](b[i].id);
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
    this.mods = modsOf(this.tree.mods);
    this.rates = [...s.rates]; this.amounts = [...s.amounts];
    if (this.mod >= this.mods.length) this.mod = -1;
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
    const old = this.tree, t = rebuild(old, pieces, defs);
    this.remember();
    this.tree = t;
    this.adopt(old);
    this.tidy();
  }
  private remember() {
    this.undos.push({ text: this.text, ids: this.tree.nodes.map((n): [number, string] => [n.at, n.id]), moved: [...this.moved], off: [...this.off], routes: [...this.routes], muted: [...this.muted], rates: [...this.rates], amounts: [...this.amounts], sel: this.sel });
    if (this.undos.length > 200) this.undos.shift();
  }
  private tidy() { // forget what belonged to functions that are gone
    // an unknown function may become known when its extension loads: keep what belongs to it
    const knob = (k: string) => (/^mod\d/.test(k) && !!this.mods[parseInt(k.slice(3))]) || !!this.find(k)?.p.knob || this.byId(k.split(':')[0])?.def.type === 'unknown';
    for (const k of this.moved.keys()) if (!knob(k)) this.moved.delete(k);
    for (const k of this.routes.keys()) if (!knob(k.slice(k.indexOf('>') + 1))) this.routes.delete(k);
    for (const [k, d] of this.routes) if (!d && !this.unknown(k.slice(k.indexOf('>') + 1))) this.routes.delete(k);
    for (const id of this.muted) if (!this.byId(id)) this.muted.delete(id);
    for (const id of this.off) if (!this.byId(id)) this.off.delete(id);
    if (!this.node) this.sel = this.tree.roots[0]?.nodes[0]?.id ?? '';
    if (!/^mod\d/.test(this.touched) && !this.find(this.touched)) this.touched = '';
  }
}
