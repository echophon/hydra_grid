// The built-in modulators. Code can change them and add more: let slow = lfo('sine', 0.05).
// All go between -1 and 1; p = phase in cycles.
import { RATES } from './config';
import type { ModDef } from './tree';

const rnd = (n: number, seed: number) => { const s = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; };
const smooth = (p: number, seed: number) => {
  const i = Math.floor(p), f = p - i;
  return rnd(i, seed) + (rnd(i + 1, seed) - rnd(i, seed)) * f * f * (3 - 2 * f);
};
export const SHAPES: { name: string; at(p: number): number }[] = [
  { name: 'sine', at: (p) => Math.sin(p * 2 * Math.PI) },
  { name: 'ramp', at: (p) => (p % 1) * 2 - 1 },
  { name: 'pulse', at: (p) => (p % 1 < 0.5 ? 1 : -1) },
  { name: 'decay', at: (p) => Math.exp(-5 * (p % 1)) },
  { name: 'steps', at: (p) => rnd(Math.floor(p), 1) },
  { name: 'wander', at: (p) => smooth(p, 2) },
];

export const MAX_MODS = 14; // keys in row 7 of the modulation page
/** a modulator: its row-7 place is its place in the list */
export interface Mod { name: string; /** its line in the code, if it has one */ def?: ModDef; rate: number; amount: number }
/** the built-in ones keep their places; the code's own follow in the order they're written */
export function modsOf(defs: ModDef[]): Mod[] {
  const own = defs.filter((d) => !SHAPES.some((s) => s.name === d.name));
  const mod = (name: string, rate: number): Mod => {
    const def = defs.find((d) => d.name === name), v = (p: { value: number } | undefined, or: number) => (p && Number.isFinite(p.value) ? p.value : or);
    return { name, def, rate: v(def?.speed, rate), amount: v(def?.depth, 1) };
  };
  return [...SHAPES.map((s, i) => mod(s.name, RATES[i])), ...own.map((d) => mod(d.name, 0.2))];
}
