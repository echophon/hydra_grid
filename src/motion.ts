// Values over time: the modulators (which can modulate each other), smoothing, and speeds that can
// change without the picture jumping.
import { defs } from './defs';
import { MODS } from './mods';
import { keyOf, type Patch } from './patch';
import { clamp, rangeOf, toPos, toVal } from './ranges';
import type { Node, Param } from './tree';

// Hydra multiplies these by the total time, so changing one would make the picture jump by
// (change × time). We add up what they've travelled instead, and hand Hydra the speed that gives it.
const timed = (n: Node, p: Param) => (!defs.isOwn(n.def.name) ? new RegExp(`\\btime\\s*\\*\\s*${p.name}\\b|\\b${p.name}\\s*\\*\\s*time\\b`).test(n.def.glsl ?? '') : core(n, p));
const core = (n: Node, p: Param) => /^(sync|speed|speedX|speedY)$/.test(p.name) || (n.def.name === 'noise' && p.name === 'offset');

export class Motion {
  /** each modulator's signal, -1..1 (a modulated depth can take it to ±2) */
  signal = MODS.map(() => 0);
  phase = MODS.map(() => 0);
  /** held "push to maximum" keys → 'id:param' */
  push = new Map<string, string>();
  private now = new Map<string, { pos: number; v: number }>();
  private travel = new Map<string, number>();

  constructor(private patch: Patch) {}

  reset() { this.now.clear(); this.travel.clear(); this.push.clear(); }
  sum(key: string) {
    let s = 0;
    if (this.patch.muted.has(key.slice(0, key.indexOf(':')))) return 0;
    for (let m = 0; m < MODS.length; m++) { const d = this.patch.routes.get(`${m}>${key}`); if (d) s += d * this.signal[m]; }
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
    const faster = MODS.map((_, m) => 2 ** (6 * this.sum(`mod${m}:speed`)));
    const deeper = MODS.map((_, m) => 1 + 2 * this.sum(`mod${m}:depth`));
    this.phase = this.phase.map((p, m) => p + dt * this.patch.rates[m] * faster[m]);
    this.signal = MODS.map((mod, m) => clamp(mod.at(this.phase[m]) * this.patch.amounts[m] * deeper[m], -2, 2));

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
