import { describe, expect, it } from 'vitest';
import { START } from '../src/config';
import { marksOf } from '../src/marks';
import { Motion } from '../src/motion';
import { keyOf, Patch } from '../src/patch';
import { Surface } from '../src/surface';

function rig(code = START) {
  const patch = new Patch(code), motion = new Motion(patch), surface = new Surface(patch, motion);
  let now = 0, time = 0;
  const step = (s = 0.016) => { now += s * 1000; motion.tick(s, time); time += s; return surface.frame(now); };
  const down = (x: number, y: number) => surface.key(x, y, true, now);
  const up = (x: number, y: number) => surface.key(x, y, false, now);
  const tap = (x: number, y: number) => { down(x, y); up(x, y); step(); };
  const hold = (x: number, y: number) => { down(x, y); step(0.2); step(0.2); up(x, y); step(); };
  /** held long enough, but no frame was drawn meanwhile */
  const slow = (x: number, y: number) => { down(x, y); now += 400; up(x, y); step(); };
  return { slow, patch, motion, surface, step, down, up, tap, hold, clock: (t: number) => { time = t; } };
}
const name = (r: ReturnType<typeof rig>) => r.patch.node!.name;

describe('structure page', () => {
  it('tap selects, hold goes inside, row 1 comes back out', () => {
    const r = rig();
    r.tap(2, 0); expect(name(r)).toBe('add');
    r.hold(2, 0); expect(name(r)).toBe('src');
    r.hold(3, 0); expect(name(r)).toBe('shape');
    r.tap(1, 1); expect(name(r)).toBe('mask');
    r.tap(0, 1); expect(name(r)).toBe('add');
  });
  it('a short press doesn’t go inside, even if the key is pressed again', () => {
    const r = rig();
    r.down(2, 0); r.step(0.2); r.up(2, 0); r.step(0.2); r.step(0.2);
    expect(name(r)).toBe('add');
  });
  it('faders set values; two keys = halfway', () => {
    const r = rig('osc(12).rotate(0).out()');
    r.tap(1, 0); r.tap(15, 2);
    const n = r.patch.node!;
    expect(r.patch.base(n, n.params[0])).toBeCloseTo(Math.PI, 1);
    r.down(0, 2); r.down(15, 2); r.up(0, 2); r.up(15, 2);
    expect(r.patch.base(n, n.params[0])).toBeCloseTo(0, 5);
  });
  it('"more" reaches a fifth parameter, and resets on another function', () => {
    const r = rig('osc().scale(1).out()');
    r.tap(1, 0); r.tap(6, 6);
    expect(r.surface.describe(0, 2)).toContain('offsetY');
    r.tap(0, 0);
    expect(r.surface.describe(0, 2)).toContain('frequency');
  });
  it('long chains scroll so every function is reachable', () => {
    const r = rig('osc()' + '.rotate(0.1)'.repeat(40) + '.hue(0.5).out()');
    for (let i = 0; i < 10; i++) r.tap(15, 0);
    expect(name(r)).toBe('hue');
    for (let i = 0; i < 10; i++) r.tap(0, 0);
    expect(name(r)).toBe('osc');
  });
  it('several chains: row 1 picks one', () => {
    const r = rig('osc().out(o0)\nvoronoi().out(o1)');
    r.tap(9, 1); expect(name(r)).toBe('voronoi');
  });
  it('every key on both pages is safe, with any code', () => {
    for (const code of [START, '', 'solid().out()', 'prev().sum(1).out()', 'src(o0).layer(osc()).out()']) {
      const r = rig(code);
      for (const page of [0, 1, 2]) {
        r.surface.go(page);
        for (let y = 0; y < 8; y++) for (let x = 0; x < 16; x++) if (!(x >= 14 && y === 7)) { r.tap(x, y); r.hold(x, y); r.surface.describe(x, y); r.surface.current.rows?.(); }
      }
      for (const row of r.step()) for (const l of row) expect(l).toBeGreaterThanOrEqual(0);
      new Patch(r.patch.running());
    }
  });
});

describe('overview page', () => {
  const open = (code?: string) => { const r = rig(code); r.tap(15, 7); r.tap(14, 7); return r; };
  const key = (r: ReturnType<typeof rig>, i: number) => r.patch.columns()[i].key;
  it('tap connects and tap again disconnects; nothing in between', () => {
    const r = open();
    r.tap(4, 0);
    const k = key(r, 3);
    expect(r.patch.node!.name).toBe('shape');
    expect(r.patch.depth(0, k)).toBe(0.18);
    expect([r.patch.mod, r.patch.touched]).toEqual([0, k]);
    r.tap(4, 0);
    expect(r.patch.routes.size).toBe(0);
  });
  it('holding a crossing only selects it, connected or not', () => {
    const r = open();
    r.hold(4, 0); expect(r.patch.routes.size).toBe(0);
    expect(r.patch.touched).toBe(key(r, 3));
    r.tap(4, 0); r.hold(4, 0); expect(r.patch.routes.size).toBe(1);
  });
  it('the fader sets a held or selected connection’s depth; reconnecting remembers it', () => {
    const r = open();
    r.down(4, 0); r.step(0.05); r.tap(12, 7); r.up(4, 0); // quick, but it used the fader: not a tap
    expect(r.patch.depth(0, key(r, 3))).toBe(0.5);
    r.tap(7, 7); // still selected after letting go
    expect(r.patch.depth(0, key(r, 3))).toBeCloseTo(0.125);
    r.tap(4, 0); r.tap(4, 0);
    expect(r.patch.depth(0, key(r, 3))).toBeCloseTo(0.125);
  });
  it('select a modulator: the fader is its speed, or with x13 its depth', () => {
    const r = open();
    r.tap(0, 2); expect([r.patch.mod, r.patch.touched]).toEqual([2, '']);
    r.tap(12, 7); expect(r.patch.rates[2]).toBe(8);
    r.tap(13, 7); r.tap(7, 7); expect(r.patch.amounts[2]).toBe(0.5);
    expect(r.patch.rates[2]).toBe(8);
    expect(r.patch.routes.size).toBe(0);
  });
  it('selecting a modulator marks every number it moves', () => {
    const r = open();
    r.tap(1, 0); r.tap(4, 0); r.tap(2, 1); r.tap(0, 0);
    const m = marksOf(r.patch).filter((q) => q.kind === 'target').map((q) => r.patch.text.slice(q.from, q.to));
    expect(m).toEqual(['12', '60']);
  });
  it('row 6: tap selects a number (the fader is its value), hold pushes it', () => {
    const r = open();
    r.tap(1, 6); expect([r.patch.mod, r.patch.touched]).toEqual([-1, key(r, 0)]);
    expect(r.motion.push.size).toBe(0);
    r.tap(12, 7); expect(r.patch.moved.get(key(r, 0))).toBe(120);
    expect(r.patch.routes.size).toBe(0);
    r.down(2, 6); r.step(0.4); r.step(0.5); expect(r.motion.pos(key(r, 1))).toBeGreaterThan(0.9);
    r.up(2, 6); expect(r.motion.push.size).toBe(0);
  });
  it('hold a modulator and tap another: it modulates that one', () => {
    const r = open();
    r.down(0, 5); r.tap(0, 0); expect(r.patch.depth(5, 'mod0:speed')).toBe(0.18);
    r.tap(12, 7); expect(r.patch.depth(5, 'mod0:speed')).toBe(0.5); // selected
    r.tap(0, 0); r.up(0, 5);
    expect(r.patch.routes.size).toBe(0);
    r.tap(13, 7); r.down(0, 5); r.tap(0, 0); r.up(0, 5);
    expect(r.patch.depth(5, 'mod0:depth')).toBeGreaterThan(0);
  });
  it('x14 disconnects what’s selected; held, everything', () => {
    const r = open();
    for (const [x, y] of [[1, 0], [2, 0], [1, 1], [3, 2]]) r.tap(x, y);
    r.tap(0, 0); r.tap(14, 7); expect(r.patch.routes.size).toBe(2);
    r.tap(1, 6); r.tap(14, 7); expect(r.patch.routes.size).toBe(1);
    r.hold(14, 7); expect(r.patch.routes.size).toBe(0);
    r.patch.undo(); expect(r.patch.routes.size).toBe(1);
  });
  it('clicking a number in the code selects it and shows its bank', () => {
    const r = open();
    r.patch.selectAt(r.patch.text.indexOf('2.9') + 1);
    r.step();
    expect(r.patch.columns()[25].p.text).toBe('2.9');
    expect(r.patch.touched).toBe(key(r, 25));
    expect(r.surface.describe(11, 6)).toContain('2.9'); // column 25 = second bank, x11
  });
  it('reaches every number, however many', () => {
    const r = open('osc()' + '.color(1,2,3,4)'.repeat(50) + '.out()');
    for (let i = 0; i < 20; i++) r.tap(1, 7);
    r.tap(5, 6); // 200 = 13 × 15 + 5
    expect(r.patch.touched).toBe(key(r, 199));
  });
  it('changing page lets everything go: no push, no late connection', () => {
    const r = open();
    r.down(1, 6); r.step(0.4); r.step(); expect(r.motion.push.size).toBe(1);
    r.down(3, 3); r.tap(15, 7); r.up(1, 6); r.up(3, 3);
    expect(r.motion.push.size).toBe(0);
    expect(r.patch.routes.size).toBe(0);
  });
  it('the selected modulator is always brighter than the others', () => {
    const r = open();
    r.tap(0, 3);
    for (let i = 0; i < 200; i++) { const f = r.step(0.05); for (const m of [0, 1, 2, 4, 5]) expect(f[3][0]).toBeGreaterThan(f[m][0]); }
  });
  it('a connection whose brightness is its depth doesn’t flicker', () => {
    const r = open();
    r.tap(1, 0); r.tap(1, 6);
    const seen = new Set<number>();
    for (let i = 0; i < 100; i++) seen.add(r.step(0.05)[0][1]);
    expect(seen.size).toBe(1);
  });
});

describe('modulation page: structure, seen through a modulator', () => {
  const at = (r: ReturnType<typeof rig>, i: number) => keyOf(r.patch.node!, r.patch.node!.params[i]);
  it('navigating on either page does exactly the same, and flipping keeps the place', () => {
    const a = rig(), b = rig();
    b.tap(15, 7);
    const moves: [string, number, number][] = [['tap', 2, 0], ['hold', 2, 0], ['tap', 3, 0], ['hold', 3, 0], ['tap', 2, 0], ['tap', 1, 1], ['tap', 0, 1], ['hold', 5, 0], ['hold', 1, 0]];
    for (const [how, x, y] of moves) {
      (a as any)[how](x, y); (b as any)[how](x, y);
      expect(b.patch.text.slice(b.patch.node!.at, b.patch.node!.end)).toBe(a.patch.text.slice(a.patch.node!.at, a.patch.node!.end));
      const here = b.patch.sel;
      b.tap(15, 7); expect(b.patch.sel).toBe(here); b.tap(15, 7); expect(b.patch.sel).toBe(here);
    }
  });
  it('the same row is the same parameter on both pages, also after "more"', () => {
    const r = rig('osc().scale(1).out()');
    r.tap(1, 0);
    const names = () => r.surface.current.rows!().slice(2, 6).map((x) => x.name);
    const before = names();
    r.tap(15, 7); expect(names()).toEqual(before);
    r.tap(6, 6); expect(names()[0]).toBe('offsetY');
    r.tap(15, 7); expect(names()[0]).toBe('offsetY');
  });
  it('a fader connects, sets depth, and at x0 disconnects', () => {
    const r = rig(); r.tap(15, 7);
    r.tap(5, 7); r.tap(15, 2);
    expect(r.patch.depth(5, at(r, 0))).toBe(0.5);
    r.down(5, 2); r.down(10, 2); r.up(5, 2); r.up(10, 2);
    expect(r.patch.depth(5, at(r, 0))).toBeCloseTo(0.5 * 0.25);
    r.tap(0, 2); expect(r.patch.routes.size).toBe(0);
    expect(r.patch.moved.size).toBe(0);
  });
  it('the modulator stays chosen while you move around, and comes along to and from the overview', () => {
    const r = rig(); r.tap(15, 7);
    r.tap(3, 7); r.tap(1, 0); r.tap(15, 7); r.tap(2, 0); r.tap(15, 7);
    r.tap(8, 2); expect(r.patch.depth(3, at(r, 0))).toBeGreaterThan(0);
    r.tap(14, 7); expect(r.patch.mod).toBe(3);
    r.tap(0, 1); r.tap(15, 7);
    r.tap(8, 2); expect(r.patch.depth(1, at(r, 0))).toBeGreaterThan(0);
  });
  it('an unwritten parameter can be modulated; your own code can’t', () => {
    const r = rig('shape(60).rotate(() => time).out()'); r.tap(15, 7);
    r.tap(8, 3); expect(r.patch.depth(0, at(r, 1))).toBeGreaterThan(0);
    r.tap(1, 0); r.down(8, 2); expect(r.patch.routes.size).toBe(1);
    expect(r.patch.message).toContain('yours, in code');
  });
  it('hold a modulator = inside it: its settings, and what moves them', () => {
    const r = rig(); r.tap(15, 7);
    r.tap(5, 7); r.hold(0, 7); // wander chosen, into sine
    expect(r.surface.current.rows!()[2].name).toBe('speed');
    r.tap(15, 2); expect(r.patch.rates[0]).toBe(8);
    r.tap(0, 3); expect(r.patch.amounts[0]).toBe(0);
    r.tap(15, 4); expect(r.patch.depth(5, 'mod0:speed')).toBe(0.5); // wander is still the chosen one
    r.tap(1, 7); r.tap(15, 5); expect(r.patch.depth(1, 'mod0:depth')).toBe(0.5);
    r.tap(2, 0); r.tap(15, 2); expect(r.patch.rates[2]).toBe(8); // row 0: the other modulators
    r.tap(0, 1); expect(r.surface.current.rows!()[2].name).toBe('frequency'); // back out
  });
  it('a short tap never goes inside; flipping page comes back out', () => {
    const r = rig(); r.tap(15, 7);
    r.tap(0, 7); expect(r.surface.current.rows!()[2].name).toBe('frequency');
    r.hold(0, 7); r.tap(15, 7); r.tap(15, 7);
    expect(r.surface.current.rows!()[2].name).toBe('frequency');
  });
  it('spread: over the written numbers of one function, or with everything inside it', () => {
    const r = rig(); r.tap(15, 7);
    r.tap(1, 6); expect(r.patch.routes.size).toBe(3); // osc(12,0.1,1.6)
    r.patch.undo(); expect(r.patch.routes.size).toBe(0);
    r.down(5, 7); r.step(0.4); r.tap(2, 0); r.up(5, 7); // add: 0.4, rotate, scale ×2, mask(shape, scale, repeat ×2), scrollY ×2
    expect(r.patch.targets(5).length).toBe(10);
    expect(r.patch.node!.name).toBe('osc'); // selection untouched
    expect(r.surface.current.rows!()[2].name).toBe('frequency'); // and not inside wander
    r.down(5, 7); r.tap(2, 0); r.up(5, 7);
    expect(r.patch.targets(5).length).toBe(10);
  });
  it('mute stops a function’s modulation and gives it back; disconnect removes it; undo restores', () => {
    const r = rig(); r.tap(15, 7);
    r.tap(1, 6);
    const key = at(r, 0), seen = () => { const s = new Set<number>(); for (let i = 0; i < 60; i++) { r.step(0.1); s.add(r.motion.value(key)); } return s.size; };
    expect(seen()).toBeGreaterThan(5);
    r.tap(0, 6); for (let i = 0; i < 60; i++) r.step(0.1);
    expect(seen()).toBe(1); expect(r.motion.value(key)).toBe(12);
    const again = new Patch(r.patch.save()); expect(again.muted.size).toBe(1);
    r.tap(0, 6); expect(seen()).toBeGreaterThan(5);
    r.tap(2, 6); expect(r.patch.routes.size).toBe(0);
    r.tap(5, 6); expect(r.patch.routes.size).toBe(3);
  });
  it('one slide is one undo, and never swallows a code edit', () => {
    const r = rig();
    r.tap(0, 7); r.tap(15, 7);
    const text = r.patch.text;
    for (let x = 1; x < 16; x++) r.tap(x, 2);
    r.tap(5, 6); expect(r.patch.routes.size).toBe(0); expect(r.patch.text).toBe(text);
    r.tap(5, 6); expect(r.patch.text).toBe(START);
  });
  it('functions that move are lit differently, also when only something inside moves', () => {
    const r = rig(); r.tap(15, 7);
    const before = r.step()[0][2];
    r.down(0, 7); r.tap(2, 0); r.up(0, 7);
    let most = 0; for (let i = 0; i < 100; i++) most = Math.max(most, r.step(0.05)[0][2]);
    expect(most).toBeGreaterThan(before);
  });
  it('blue marks follow the chosen modulator; structure shows none', () => {
    const r = rig(); const blue = () => marksOf(r.patch).filter((m) => m.kind === 'target').length;
    r.tap(15, 7); r.tap(1, 6); r.tap(1, 0); expect(blue()).toBe(3);
    r.tap(4, 7); expect(blue()).toBe(0);
    r.tap(0, 7); r.tap(15, 7); expect(blue()).toBe(0);
  });
});

describe('on slow frames', () => {
  it('a hold still counts', () => {
    const r = rig();
    r.slow(2, 0); expect(r.patch.node!.name).toBe('src');
    r.tap(15, 7); r.slow(0, 7); expect(r.surface.current.rows!()[2].name).toBe('speed');
    r.tap(14, 7); for (const x of [1, 2, 3]) r.tap(x, 0);
    r.slow(4, 1); expect(r.patch.routes.size).toBe(3);
    r.slow(14, 7); expect(r.patch.routes.size).toBe(0);
  });
});

describe('motion', () => {
  it('at rest, every value is exactly what the code says', () => {
    const r = rig();
    for (let i = 0; i < 20; i++) r.step();
    for (const { key, p } of r.patch.columns()) expect(r.motion.value(key)).toBe(p.value);
  });
  it('routed numbers move inside their range, the others don’t', () => {
    const r = rig();
    const cols = r.patch.columns();
    for (let i = 0; i < 6; i++) r.patch.route(i, cols[i].key, 0.5);
    const seen = cols.map(() => new Set<number>());
    for (let i = 0; i < 400; i++) { r.step(0.05); cols.forEach((c, k) => { const v = r.motion.value(c.key); expect(Number.isFinite(v)).toBe(true); seen[k].add(v); }); }
    cols.forEach((_, k) => (k < 6 ? expect(seen[k].size).toBeGreaterThan(5) : expect(seen[k].size).toBe(1)));
  });
  it('modulators feeding each other in a loop stay finite', () => {
    const r = rig();
    for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) { r.patch.routes.set(`${a}>mod${b}:speed`, 0.5); r.patch.routes.set(`${a}>mod${b}:depth`, 0.5); }
    for (let i = 0; i < 5000; i++) { r.step(); for (const s of r.motion.signal) expect(Math.abs(s)).toBeLessThanOrEqual(2); }
    for (const p of r.motion.phase) expect(Number.isFinite(p)).toBe(true);
  });
  it('late in a session, changing a speed doesn’t jump', () => {
    const r = rig('osc(12,0.1).scrollX(0,0.1).out()');
    const t0 = 3000;
    r.clock(t0);
    r.step(0.016);
    const osc = r.patch.tree.nodes[0], sx = r.patch.tree.nodes[1];
    const far = (t: number) => [r.motion.live(keyOf(osc, osc.params[1]), t) * r.motion.value(keyOf(osc, osc.params[0])) * t, r.motion.live(keyOf(sx, sx.params[1]), t) * t];
    let t = t0 + 0.016;
    let was = far(t);
    expect(was[1]).toBeCloseTo(0.1 * t, 2);
    r.patch.set(osc, osc.params[0], 100); r.patch.set(osc, osc.params[1], 1); r.patch.set(sx, sx.params[1], 1);
    for (let i = 0; i < 100; i++) {
      r.step(0.016); t += 0.016;
      const is = far(t);
      expect(Math.abs(is[0] - was[0])).toBeLessThan(2); // radians per frame: 100 × 1 × 0.016 = 1.6 at most
      expect(Math.abs(is[1] - was[1])).toBeLessThan(0.02);
      was = is;
    }
  });
});
