// A captured sketch, run without the grid, must give Hydra the same numbers the grid does.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { START } from '../src/config';
import { defs } from '../src/defs';
import { Motion } from '../src/motion';
import { keyOf, Patch } from '../src/patch';

afterEach(() => { vi.restoreAllMocks(); });
/** Hydra, as far as a sketch can tell: every call's arguments, in the order they're written */
function plain(code: string, scope: Record<string, unknown> = {}) {
  const calls: { name: string; args: any[] }[] = [];
  const chain: any = new Proxy({}, { get: (_t, name: string) => (...args: any[]) => { calls.push({ name, args }); return chain; } });
  const sources = ['osc', 'noise', 'shape', 'voronoi', 'gradient', 'src', 'solid'];
  new Function(...Object.keys(scope), ...sources, 'o0', `(() => {\n${code}\n})()`)(...Object.values(scope), ...sources.map((s) => (...args: any[]) => { calls.push({ name: s, args }); return chain; }), {});
  return { calls, at: (name: string, i: number, time: number) => { const v = calls.filter((c) => c.name === name)[0].args[i]; return typeof v === 'function' ? v({ time }) : v; } };
}
/** the biggest difference between the grid's numbers and the sketch's, over ten seconds. get: function, argument number */
function compare(p: Patch, watch: [string, string, number][], noisy = true) {
  let clock = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  const m = new Motion(p);
  plain(p.running(), { ...m.scope(), $: () => 0 }); // the grid's own run, for shapes of your own
  const h = plain(p.baked());
  let time = 5, worst = 0, moved = 0;
  const first = new Map<string, number>();
  h.calls.forEach((c) => c.args.forEach((a) => typeof a === 'function' && a({ time }))); // the sketch's first frame
  m.tick(0, time);
  for (let f = 0; f < 600; f++) {
    const dt = 0.01 + (noisy ? 0.01 * ((f * 7) % 5) / 5 : 0.005);
    clock += dt * 1000; m.tick(dt, time); time += dt;
    for (const [name, param, i] of watch) {
      const n = p.tree.nodes.find((x) => x.name === name)!, key = keyOf(n, n.params.find((q) => q.name === param)!);
      const a = m.live(key, time), b = h.at(name, i, time), id = name + param;
      expect(typeof b).toBe('number');
      if (!first.has(id)) first.set(id, a);
      moved = Math.max(moved, Math.abs(a - first.get(id)!));
      worst = Math.max(worst, Math.abs(a - b) / (1 + Math.abs(a)));
    }
  }
  expect(moved).toBeGreaterThan(0.01); // it must have been worth comparing
  return worst;
}
const route = (p: Patch, m: number, name: string, param: string, d: number) => p.route(m, keyOf(p.tree.nodes.find((n) => n.name === name)!, p.tree.nodes.find((n) => n.name === name)!.params.find((q) => q.name === param)!), d);

describe('plain Hydra gets the same numbers', () => {
  for (let m = 0; m < 6; m++) it(`modulator ${m}`, () => {
    const p = new Patch('osc(12, 0.1).rotate(0.2).out()'); route(p, m, 'rotate', 'angle', 0.3);
    expect(compare(p, [['rotate', 'angle', 0]])).toBeLessThan(0.01);
  });
  it('logarithmic ranges, several at once, clamped at the ends', () => {
    const p = new Patch('noise(3).out()'); route(p, 0, 'noise', 'scale', 0.5); route(p, 5, 'noise', 'scale', 0.4);
    expect(compare(p, [['noise', 'scale', 0]])).toBeLessThan(0.01);
  });
  it('speeds, without jumps', () => {
    const p = new Patch('osc(12, 0.1).rotate(0, 0.1).out()'); route(p, 0, 'rotate', 'speed', 0.3); route(p, 1, 'osc', 'sync', 0.3);
    expect(compare(p, [['rotate', 'speed', 1], ['osc', 'sync', 1]])).toBeLessThan(0.02);
  });
  it('an osc whose frequency moves', () => {
    const p = new Patch('osc(12, 0.1).out()'); route(p, 0, 'osc', 'frequency', 0.3);
    expect(compare(p, [['osc', 'frequency', 0], ['osc', 'sync', 1]])).toBeLessThan(0.02);
  });
  it('modulators moving each other, in a loop, and defined in any order', () => {
    const p = new Patch("let b1 = lfo('ramp', mod(0.5, a1(0.2)), 0.8)\nosc(1).rotate(mod(0.2, b1(0.3), sine(0.1))).out()\nlet a1 = lfo('wander', 0.3)");
    p.route(6, 'mod7:depth', 0.4); p.route(7, 'mod6:speed', 0.1); p.route(0, 'mod6:depth', 0.2);
    expect(compare(p, [['rotate', 'angle', 0]])).toBeLessThan(0.02);
  });
  it('your own shape and settings; muted ones keep still', () => {
    const p = new Patch("let k = 2\nlet up = lfo(p => Math.sin(p) ** 3, k * 0.5, () => 0.7)\nnoise(mute(3, up(0.4))).rotate(mod(0.2, up(0.4))).out()");
    expect(compare(p, [['rotate', 'angle', 0], ['noise', 'scale', 0]])).toBeLessThan(0.02);
  });
  it('a redefined built-in without a shape keeps its own', () => {
    const p = new Patch('let ramp = lfo()\nosc(1).rotate(mod(0.2, ramp(0.4))).out()');
    expect(compare(p, [['rotate', 'angle', 0]])).toBeLessThan(0.02);
  });
  it('the starting patch with everything modulated', () => {
    const p = new Patch(START); p.columns().forEach((c, i) => p.route(i % 6, c.key, 0.2)); p.rates[5] = 2; p.route(0, 'mod5:speed', 0.2);
    expect(compare(p, [['osc', 'frequency', 0], ['osc', 'sync', 1], ['repeat', 'repeatX', 0], ['scrollX', 'speed', 1], ['blend', 'amount', 1]].filter(([n]) => p.tree.nodes.some((x) => x.name === n)) as any)).toBeLessThan(0.02);
  });
  it('signals in your own functions, used directly or in arithmetic', () => {
    let clock = 0; vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const p = new Patch("osc(sine(4), () => 1 + sine(0.5)).out()"), h = plain(p.baked());
    h.at('osc', 0, 1); clock = 1000 * 0.1; h.at('osc', 0, 1.1);
    const s = Math.sin(0.1 * 0.2 * 2 * Math.PI);
    expect(h.at('osc', 0, 1.1)).toBeCloseTo(4 * s); expect(h.at('osc', 1, 1.1)).toBeCloseTo(1 + 0.5 * s);
  });
  it('bypassed calls don’t run', () => {
    const p = new Patch('osc(1).rotate(1).modulate(noise(1).hue(1)).out()'); for (const n of ['rotate', 'hue', 'modulate']) p.off.add(p.tree.nodes.find((x) => x.name === n)!.id);
    expect(plain(p.baked()).calls.map((c) => c.name)).toEqual(['osc', 'out']);
  });
  it('needs nothing from the grid', () => { // every name it uses is Hydra's, JavaScript's or its own
    const p = new Patch(START); p.route(5, p.columns()[0].key, 0.2);
    expect(() => plain(p.baked())).not.toThrow(); expect(p.baked()).not.toContain('$('); expect(defs.source('lfo')).toBeUndefined();
  });
});
