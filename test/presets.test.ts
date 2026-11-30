import { describe, expect, it } from 'vitest';
import { Motion } from '../src/motion';
import { keyOf, Patch } from '../src/patch';
import { Presets, SLOTS, type Store } from '../src/presets';
import { Surface } from '../src/surface';

const memory = () => { const m = new Map<string, string>(); return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } }; };
function rig(code = 'osc(12).out()', store: Store = memory()) {
  const patch = new Patch(code), motion = new Motion(patch);
  const presets = new Presets({ text: () => patch.baked(), state: () => patch.save(), play: (t) => { patch.load(t); motion.reset(); } }, store);
  const surface = new Surface(patch, motion, presets);
  let now = 0;
  const step = (ms = 16) => { now += ms; motion.tick(ms / 1000, now / 1000); return surface.frame(now); };
  const down = (x: number, y: number) => surface.key(x, y, true, now), up = (x: number, y: number) => surface.key(x, y, false, now);
  const tap = (x: number, y: number) => { down(x, y); up(x, y); step(); };
  const hold = (x: number, y: number) => { down(x, y); step(200); step(200); up(x, y); return step(); };
  const slow = (x: number, y: number) => { down(x, y); now += 400; up(x, y); step(); };
  tap(15, 6);
  return { patch, presets, surface, store, step, down, up, tap, hold, slow };
}

describe('presets page', () => {
  it('hold saves, tap loads, everything included', () => {
    const r = rig(), n = r.patch.node!, k = keyOf(n, n.params[0]);
    r.patch.set(n, n.params[0], 20); r.patch.route(5, k, 0.3); r.patch.rates[5] = 2; // not captured
    const was = r.patch.save(), baked = r.patch.baked();
    r.hold(3, 2); expect(r.presets.get(35)).toBe(baked); expect(r.patch.save()).toBe(was); // saving doesn’t touch the patch
    expect(r.presets.changed).toBe(false);
    r.patch.load('noise(3).out()'); r.tap(3, 2);
    expect(r.patch.save()).toBe(baked); expect(r.presets.now).toBe(35); expect(r.presets.changed).toBe(false);
  });
  it('a hold never loads, and a tap never saves, even on a slow frame', () => {
    const r = rig(); r.hold(0, 0); r.patch.load('noise(3).out()');
    r.slow(0, 0); expect(r.patch.text).toBe('noise(3).out()'); expect(r.presets.get(0)).toBe('noise(3).out()');
    r.tap(1, 0); expect(r.presets.get(1)).toBe(null); expect(r.patch.message).toContain('hold to save');
  });
  it('loading goes to the structure page, from either page; saving, an empty place or a broken preset doesn’t', () => {
    const r = rig(); r.hold(0, 0); expect(r.surface.page).toBe(3);
    r.tap(5, 5); expect(r.surface.page).toBe(3);
    r.presets.adopt(1, 'osc('); r.tap(1, 0); expect(r.surface.page).toBe(3); expect(r.patch.message).toContain('can’t load');
    r.tap(0, 0); expect(r.surface.page).toBe(0); expect(r.patch.message).toBe('preset 1');
    r.tap(15, 7); r.tap(15, 6); r.tap(0, 0); expect(r.surface.page).toBe(0);
  });
  it('undo brings back unsaved work after a load, and a preset saved over', () => {
    const r = rig(); r.hold(0, 0);
    r.patch.load('noise(3).out()'); r.tap(0, 0); r.tap(15, 6); r.tap(0, 7);
    expect(r.patch.text).toBe('noise(3).out()');
    r.hold(0, 0); r.tap(0, 7); expect(r.presets.get(0)).toBe('osc(12).out()');
    r.tap(0, 7); expect(r.presets.get(0)).toBe(null); // the first save
    expect(r.presets.canUndo).toBe(false);
  });
  it('clear needs two keys, and can be undone', () => {
    const r = rig(); r.hold(0, 0); r.down(1, 7); r.down(0, 0); r.step(400); r.up(0, 0); r.up(1, 7);
    expect(r.presets.get(0)).toBe(null); expect(r.presets.now).toBe(-1);
    r.tap(0, 7); expect(r.presets.get(0)).toBe('osc(12).out()');
  });
  it('shows what’s empty, full, playing and changed', () => {
    const r = rig(); r.hold(0, 0); r.hold(1, 0);
    let l = r.step(); expect([l[0][0], l[0][1], l[0][2]]).toEqual([5, 15, 1]);
    r.patch.type('osc(13).out()'); r.step(300);
    const seen = new Set(Array.from({ length: 20 }, () => r.step(100)[0][1])); expect(seen.size).toBeGreaterThan(2);
  });
  it('changing page while holding saves nothing', () => {
    const r = rig(); r.down(4, 4); r.tap(15, 7); r.step(400); r.up(4, 4); expect(r.presets.get(68)).toBe(null);
  });
  it('x15 returns to the page it came from', () => {
    const r = rig(); r.tap(15, 7); expect(r.surface.page).toBe(0);
    r.tap(15, 7); r.tap(15, 6); expect(r.surface.page).toBe(3); r.tap(15, 7); expect(r.surface.page).toBe(1);
  });
  it('row 6 of the structure page: palette banks x7–8, sources x9–14, presets x15', () => {
    const r = rig(); r.tap(15, 7);
    expect(Array.from({ length: 6 }, (_, i) => r.surface.describe(9 + i, 6)).every((t) => t.startsWith('source: '))).toBe(true);
    r.tap(9, 6); expect(r.patch.node!.name).toBe('osc'); r.tap(14, 6); expect(r.patch.node!.name).toBe('src');
    expect(r.surface.page).toBe(0); expect(r.surface.describe(15, 6)).toBe('presets');
  });
  it('all 112 keys work', () => {
    const r = rig(); for (let i = 0; i < SLOTS; i++) r.hold(i % 16, i >> 4);
    expect(Array.from({ length: SLOTS }, (_, i) => r.presets.get(i)).every((t) => t === 'osc(12).out()')).toBe(true);
  });
  it('survives a restart, knowing which one is playing', () => {
    const s = memory(); rig('osc(1).out()', s).hold(2, 0);
    const r = rig('osc(1).out()', s); expect(r.presets.now).toBe(2); expect(r.presets.changed).toBe(false);
  });
  it('a full or forbidden store says so and keeps what there was', () => {
    const s = memory(), r = rig('osc(1).out()', s); r.hold(0, 0);
    s.setItem = () => { throw new Error('full'); };
    r.patch.load('noise(3).out()'); r.down(0, 0); r.step(400);
    expect(r.presets.get(0)).toBe('osc(1).out()'); expect(r.presets.canUndo).toBe(true); expect(r.patch.message).toContain('not saved');
    expect(() => rig('osc(1).out()', { getItem() { throw 1; }, setItem() { throw 1; }, removeItem() { throw 1; } } as any)).not.toThrow();
  });
  it('a damaged preset leaves the patch alone', () => {
    const s = memory(); s.setItem('hydra_grid:preset:0', 'osc('); const r = rig('osc(1).out()', s); r.tap(0, 0);
    expect(r.patch.text).toBe('osc(1).out()'); expect(r.patch.message).toContain('can’t load'); expect(r.presets.canUndo).toBe(false);
  });
});
