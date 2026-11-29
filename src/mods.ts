// Modulators: all go between -1 and 1; p = phase in cycles.
const rnd = (n: number, seed: number) => { const s = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; };
const smooth = (p: number, seed: number) => {
  const i = Math.floor(p), f = p - i;
  return rnd(i, seed) + (rnd(i + 1, seed) - rnd(i, seed)) * f * f * (3 - 2 * f);
};
export const MODS: { name: string; at(p: number): number }[] = [
  { name: 'sine', at: (p) => Math.sin(p * 2 * Math.PI) },
  { name: 'ramp', at: (p) => (p % 1) * 2 - 1 },
  { name: 'pulse', at: (p) => (p % 1 < 0.5 ? 1 : -1) },
  { name: 'decay', at: (p) => Math.exp(-5 * (p % 1)) },
  { name: 'steps', at: (p) => rnd(Math.floor(p), 1) },
  { name: 'wander', at: (p) => smooth(p, 2) },
];
