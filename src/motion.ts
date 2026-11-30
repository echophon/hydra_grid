// Values over time: the modulators (which can modulate each other), smoothing, and speeds that can
// change without the picture jumping.
import { SHAPES } from './mods';
import { keyOf, type Patch } from './patch';
import { clamp, rangeOf, timed, toPos, toVal } from './ranges';
import { portable } from './portable';
import type { Node } from './tree';

export class Motion {
  /** each modulator's signal, -1..1 (a modulated depth can take it to ±2) */
  signal: number[] = [];
  phase: number[] = [];
  /** what the code's lfo(…) lines gave us */
  private own = new Map<string, { at?: (p: number) => number; speed?: unknown; depth?: unknown }>();
  private names: string[] = [];
  /** what went wrong in a modulator's own shape */
  error = '';
  /** held "push to maximum" keys → 'id:param' */
  push = new Map<string, string>();
  private now = new Map<string, { pos: number; v: number }>();
  private travel = new Map<string, number>();

  constructor(private patch: Patch) { this.follow(); }
  /** the list of modulators may have changed: each keeps its phase */
  private follow() {
    const names = this.patch.mods.map((m) => m.name);
    if (names.join() === this.names.join()) return;
    const at = names.map((n) => this.names.indexOf(n));
    this.signal = at.map((i) => this.signal[i] ?? 0);
    this.phase = at.map((i) => this.phase[i] ?? 0);
    this.names = names;
  }
  /** names the patch's code can use: each modulator, mod(), and what lfo(…) lines become */
  scope(): Record<string, unknown> {
    // sine(0.2) is a function Hydra can use directly, and a number in your own arithmetic
    const say = (name: string) => (amount = 1) => { const f = () => (this.signal[this.names.indexOf(name)] ?? 0) * amount; f.valueOf = f; return f; };
    this.error = '';
    const own: typeof this.own = new Map();
    this.own = own;
    return {
      ...Object.fromEntries(SHAPES.map((s) => [s.name, say(s.name)])),
      ...portable(),
      lfo: () => { throw new Error('a modulator needs a name, outside functions and loops: let slow = lfo(…)'); },
      $lfo: (name: string, shape: unknown, speed: unknown, depth: unknown) => {
        const at = typeof shape === 'function' ? (shape as (p: number) => number) : SHAPES.find((s) => s.name === (shape ?? (SHAPES.some((x) => x.name === name) ? name : 'sine')))?.at;
        if (!at) throw new Error(`${name}: no shape called ${String(shape)}. There’s ${SHAPES.map((s) => s.name).join(', ')}, or a function: p => …`);
        own.set(name, { at, speed, depth });
        return say(name);
      },
    };
  }
  private shape(m: number): number {
    const { name, def } = this.patch.mods[m];
    const at = (def && this.own.get(name)?.at) ?? SHAPES.find((s) => s.name === name)?.at;
    try { const v = at ? Number(at(this.phase[m])) : 0; if (Number.isFinite(v)) return v; this.error ||= `${name}: its shape must give a number`; }
    catch (e) { this.error ||= `${name}: ${e}`; }
    return 0;
  }
  /** a setting that's your own code: a number, or a function of time */
  private given(m: number, what: 'speed' | 'depth', time: number): number {
    const p = this.patch.mods[m].def?.[what], v = p && !p.knob ? this.own.get(this.patch.mods[m].name)?.[what] : undefined;
    if (v !== undefined) { try { const x = Number(typeof v === 'function' ? v({ time }) : v); if (Number.isFinite(x)) return x; } catch (e) { this.error ||= `${this.patch.mods[m].name}: ${e}`; } }
    return (what === 'speed' ? this.patch.rates : this.patch.amounts)[m];
  }

  reset() { this.now.clear(); this.travel.clear(); this.push.clear(); }
  sum(key: string) {
    let s = 0;
    if (this.patch.muted.has(key.slice(0, key.indexOf(':')))) return 0;
    for (let m = 0; m < this.patch.mods.length; m++) { const d = this.patch.routes.get(`${m}>${key}`); if (d) s += d * (this.signal[m] ?? 0); }
    return s;
  }
  /** where a parameter is now, 0..1 of its range */
  pos(key: string) { return this.now.get(key)?.pos ?? 0; }
  value(key: string) {
    const f = this.patch.find(key);
    return f ? this.now.get(key)?.v ?? this.patch.base(f.n, f.p) : 0;
  }
  private freq(n: Node) { // osc multiplies its speed by its frequency too
    return n.def.name === 'osc' && n.params[0].knob ? this.value(keyOf(n, n.params[0])) : 1;
  }
  /** the number to give Hydra at this time */
  live(key: string, time: number) {
    const far = this.travel.get(key);
    const f = far === undefined ? undefined : this.patch.find(key);
    return f && timed(f.n, f.p) ? far! / (this.freq(f.n) * Math.max(time, 1e-3)) : this.value(key);
  }

  /** advance by dt seconds; time = Hydra's clock before this step, speed = Hydra's speed */
  tick(dt: number, time: number, speed = 1) {
    // modulators read each other's previous values, so they may form loops
    this.follow();
    const faster = this.patch.mods.map((_, m) => 2 ** (6 * this.sum(`mod${m}:speed`)));
    const deeper = this.patch.mods.map((_, m) => 1 + 2 * this.sum(`mod${m}:depth`));
    this.phase = this.phase.map((p, m) => p + dt * this.given(m, 'speed', time) * faster[m]);
    this.signal = this.patch.mods.map((_, m) => clamp(this.shape(m) * this.given(m, 'depth', time) * deeper[m], -2, 2));

    const pushed = new Set(this.push.values());
    const seen = new Set<string>();
    for (const n of this.patch.tree.nodes) for (const p of n.params) {
      if (!p.knob) continue;
      const key = keyOf(n, p), r = rangeOf(n, p), b = this.patch.base(n, p), s = this.sum(key);
      seen.add(key);
      const at = clamp(toPos(r, b));
      const want = pushed.has(key) ? 1 : clamp(at + s);
      const cur = this.now.get(key) ?? { pos: at, v: b };
      cur.pos += (want - cur.pos) * (1 - Math.exp(-dt * (s && !pushed.has(key) ? 30 : 14)));
      cur.v = !s && !pushed.has(key) && Math.abs(cur.pos - at) < 1e-4 ? b : toVal(r, cur.pos); // at rest: exactly what the code says
      this.now.set(key, cur);
    }
    for (const n of this.patch.tree.nodes) for (const p of n.params) {
      if (!p.knob || !timed(n, p)) continue;
      const key = keyOf(n, p), v = this.value(key) * this.freq(n);
      this.travel.set(key, (this.travel.get(key) ?? v * time) + v * dt * speed);
    }
    for (const m of [this.now, this.travel]) for (const k of m.keys()) if (!seen.has(k)) m.delete(k);
  }
}
