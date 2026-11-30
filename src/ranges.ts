import { RANGES, type Range } from './config';
import { defs } from './defs';
import type { Node, Param } from './tree';

export const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));

/** a parameter's fader range; whatever the code says is always inside it */
export function rangeOf(n: Node, p: Param): Range {
  const [a, b, log] = spanOf(n, p);
  return [Math.min(a, p.value), Math.max(b, p.value), !!log && p.value > 0];
}
export const toPos = ([a, b, log]: Range, v: number) => (log ? Math.log(v / a) / Math.log(b / a) : (v - a) / (b - a));
export const toVal = ([a, b, log]: Range, t: number) => (log ? a * (b / a) ** t : a + (b - a) * t);

/** the range before the number itself is taken into account: written in the code, or from config.ts */
export function spanOf(n: Node, p: Param): Range {
  if (p.range) return [p.range.min, p.range.max, p.range.kind === 'log'];
  return RANGES[`${n.def.name}.${p.name}`] ?? RANGES[p.name] ?? (p.def ? [Math.min(0, p.def * -2), Math.max(1, p.def * 2)] : [-1, 1]);
}
// Hydra multiplies these by the total time, so changing one would make the picture jump by
// (change × time). Motion adds up what they've travelled instead, and hands Hydra the speed that gives it.
export const timed = (n: Node, p: Param) => (!defs.isOwn(n.def.name) ? new RegExp(`\\btime\\s*\\*\\s*${p.name}\\b|\\b${p.name}\\s*\\*\\s*time\\b`).test(n.def.glsl ?? '') : core(n, p));
const core = (n: Node, p: Param) => /^(sync|speed|speedX|speedY)$/.test(p.name) || (n.def.name === 'noise' && p.name === 'offset');
