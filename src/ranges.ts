import { RANGES, type Range } from './config';
import type { Node, Param } from './tree';

export const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));

/** a parameter's fader range; whatever the code says is always inside it */
export function rangeOf(n: Node, p: Param): Range {
  const [a, b, log] = RANGES[`${n.def.name}.${p.name}`] ?? RANGES[p.name] ?? (p.def ? [Math.min(0, p.def * -2), Math.max(1, p.def * 2)] : [-1, 1]);
  return [Math.min(a, p.value), Math.max(b, p.value), !!log && p.value > 0];
}
export const toPos = ([a, b, log]: Range, v: number) => (log ? Math.log(v / a) / Math.log(b / a) : (v - a) / (b - a));
export const toVal = ([a, b, log]: Range, t: number) => (log ? a * (b / a) ** t : a + (b - a) * t);
