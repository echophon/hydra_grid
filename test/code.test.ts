// Modulation as code: what it says is played, what's played can be captured.
import { describe, expect, it } from 'vitest';
import { PALETTE, SOURCES, START } from '../src/config';
import { marksOf } from '../src/marks';
import { Motion } from '../src/motion';
import { keyOf, Patch } from '../src/patch';
import { withoutLib } from '../src/portable';
import { Surface } from '../src/surface';

const nth = (p: Patch, name: string, i = 0) => p.tree.nodes.filter((n) => n.name === name)[i];
const key = (p: Patch, name: string, param = 0) => keyOf(nth(p, name), nth(p, name).params[param]);
const mod = (p: Patch, name: string) => p.mods.findIndex((m) => m.name === name);
const body = (p: Patch) => withoutLib(p.text).trimEnd();
const depth = (p: Patch, m: string, k: string) => p.depth(mod(p, m), k);
/** run the patch's code as hydra.ts does, with everything Hydra stubbed */
const run = (p: Patch, m: Motion) => {
  const any: any = new Proxy(function () {}, { get: () => any, apply: () => any });
  const s = { ...m.scope(), osc: any, o0: any, $: () => 0 };
  return new Function(...Object.keys(s), `return (() => {\n${p.running()}\n})()`)(...Object.values(s));
};
const play = (code: string) => { const p = new Patch(code), m = new Motion(p); run(p, m); let t = 0; return { p, m, step: (dt = 0.016) => { m.tick(dt, t); t += dt; } }; };

describe('modulators in code', () => {
  it('reads connections, depths, mutes, bypasses and settings', () => {
    const p = new Patch("let sine = lfo('sine', 0.5, 0.7)\nlet slow = lfo(p => p % 1, mod(0.1, sine(0.3)))\nosc(mod(12, slow(0.2), sine(-0.1)), 0.1).rotate(mod.off(0.2, sine(0.4))).scale(2)/*off*/.out()");
    expect(p.mods.map((m) => m.name)).toEqual(['sine', 'ramp', 'pulse', 'decay', 'steps', 'wander', 'slow']);
    expect([p.rates[0], p.amounts[0], p.rates[6], p.amounts[6]]).toEqual([0.5, 0.7, 0.1, 1]);
    expect(depth(p, 'slow', key(p, 'osc'))).toBe(0.2);
    expect(depth(p, 'sine', key(p, 'osc'))).toBe(-0.1);
    expect(depth(p, 'sine', 'mod6:speed')).toBe(0.3);
    expect(p.base(nth(p, 'osc'), nth(p, 'osc').params[0])).toBe(12);
    expect([...p.muted]).toEqual([nth(p, 'rotate').id]);
    expect([...p.off]).toEqual([nth(p, 'scale').id]);
    expect(p.save()).toBe(p.text); // nothing the code doesn't say
  });
  it('a modulator may be used above its line, and loop with another', () => {
    const r = play("let a1 = lfo('sine', mod(1, b1(0.2)))\nlet b1 = lfo('ramp', mod(1, a1(0.2)))\nosc(mod(12, b1(0.2))).out()");
    for (let i = 0; i < 20; i++) r.step();
    expect(r.m.value(key(r.p, 'osc'))).not.toBe(12);
  });
  it('plays your own shape, and changes to it', () => {
    const r = play('let up = lfo(p => 1)\nosc(mod(12, up(0.2))).out()');
    for (let i = 0; i < 60; i++) r.step();
    expect(r.m.signal[6]).toBe(1);
    r.p.type('let up = lfo(p => -0.5)\nosc(mod(12, up(0.2))).out()'); run(r.p, r.m); r.step();
    expect(r.m.signal[6]).toBe(-0.5);
  });
  it('a built-in can be redefined, and comes back when the line goes', () => {
    const r = play('let sine = lfo(p => 1)\nosc(1).out()'); r.step();
    expect(r.m.signal[0]).toBe(1);
    r.p.type('osc(1).out()'); r.step();
    expect(r.m.signal[0]).toBeLessThan(0.5);
  });
  it('speed can be your own code; the grid leaves it alone', () => {
    const r = play("let s9 = 2\nlet a1 = lfo('ramp', s9 * 2)\nosc(1).out()"); r.step(0.1);
    expect(r.m.phase[6]).toBeCloseTo(0.4);
    r.p.rates[6] = 7; r.p.capture();
    expect(r.p.text).toContain("lfo('ramp', s9 * 2)");
  });
  it('a broken shape says so and stays still', () => {
    for (const bad of ['p => { throw new Error("no") }', 'p => "x"']) {
      const r = play(`let up = lfo(${bad})\nosc(1).out()`); r.step();
      expect(r.m.signal[6]).toBe(0); expect(r.m.error).toContain('up');
    }
    expect(() => play("let up = lfo('sien')\nosc(1).out()")).toThrow(/up: no shape called sien/);
  });
  it('explains definitions it can’t use', () => {
    for (const [code, why] of [['lfo("sine")\nlet x = {}\nx.y = lfo("sine")', /needs a name/], ['let osc = lfo()', /can’t be called osc/], ['let q = lfo()\nq = lfo()', /twice/], [Array.from({ length: 9 }, (_, i) => `let q${i} = lfo()`).join('\n'), /room for 8/]] as const)
      expect(() => new Patch(code)).toThrow(why);
  });
  it('mod() with anything but numbers is your own code', () => {
    const p = new Patch('let x = 3\nosc(mod(x, sine(0.1)), mod(0.1, other(0.2))).out()');
    expect(nth(p, 'osc').params.map((q) => q.knob)).toEqual([false, false, true]);
  });
  it('signals can be used in your own functions', () => {
    const r = play('let up = lfo(p => 1, 1, 0.5)\nosc(() => up(4)).out()'); r.step();
    const up = (r.m.scope().$lfo as any)('up', (_: number) => 1);
    expect(up(4)()).toBe(2); expect(1 + up(4)).toBe(3);
  });
});

describe('retyping', () => {
  const code = "let sine = lfo('sine', 0.5)\nosc(mod(12, sine(0.2)), 0.1).out()";
  it('a depth you type wins; the rest of the grid’s modulation stays', () => {
    const p = new Patch(code), n = nth(p, 'osc');
    p.route(5, keyOf(n, n.params[1]), 0.3); p.set(n, n.params[0], 20);
    p.type(code.replace('0.2', '0.4'));
    expect(depth(p, 'sine', key(p, 'osc'))).toBe(0.4);
    expect(p.routes.size).toBe(2);
    expect(p.moved.size).toBe(1); // the 12 wasn't retyped
  });
  it('retyping the number keeps depths changed on the grid', () => {
    const p = new Patch(code); p.route(0, key(p, 'osc'), 0.5);
    p.type(code.replace('12', '30'));
    expect(depth(p, 'sine', key(p, 'osc'))).toBe(0.5);
  });
  it('a speed you type wins', () => {
    const p = new Patch(code); p.rates[0] = 4; p.type(code.replace('0.5', '0.9')); expect(p.rates[0]).toBe(0.9);
    const q = new Patch('osc(1).out()'); q.rates[0] = 4; q.type("let sine = lfo('sine', 0.2)\nosc(1).out()"); expect(q.rates[0]).toBe(0.2);
  });
  it('adding a modulator above another keeps each one’s connections, speed and phase', () => {
    const r = play("let b1 = lfo('ramp', 1)\nosc(mod(12, b1(0.2)), 0.1).out()");
    r.p.route(6, key(r.p, 'osc', 1), 0.3); r.p.rates[6] = 2; r.step(0.1);
    const phase = r.m.phase[6];
    r.p.type(`let a1 = lfo()\n${r.p.text}`); r.step(0);
    expect(depth(r.p, 'b1', key(r.p, 'osc', 1))).toBe(0.3);
    expect(r.p.rates[7]).toBe(2); expect(r.m.phase[7]).toBe(phase);
    expect(depth(r.p, 'a1', key(r.p, 'osc'))).toBe(0);
  });
  it('deleting the chosen modulator’s line doesn’t break any page', () => {
    const p = new Patch("let b1 = lfo()\nosc(1).out()"), m = new Motion(p), s = new Surface(p, m);
    for (const page of [1, 2]) {
      s.go(1); s.key(6, 7, true, 0); s.key(6, 7, false, 1); s.go(page);
      p.type('osc(1).out()'); m.tick(0.01, 0); s.key(2, 2, true, 2); s.key(2, 2, false, 3); s.frame(4); s.current.rows!(); s.current.describe(0, 7);
      p.undo(); m.tick(0.01, 0); s.frame(5);
      p.load("let b1 = lfo()\nosc(1).out()");
    }
  });
});

describe('capture', () => {
  it('writes everything, and nothing is left outside the code', () => {
    const p = new Patch('osc(12, 0.1).rotate(0.2).scale(1.5).out()'), n = nth(p, 'osc');
    p.set(n, n.params[0], 20);
    p.route(0, keyOf(n, n.params[0]), 0.18); p.route(5, keyOf(n, n.params[0]), 0.1);
    p.route(5, key(p, 'rotate'), 0.3); p.muted.add(nth(p, 'rotate').id);
    p.select(nth(p, 'scale')); p.bypass();
    p.rates[5] = 1.5; p.amounts[0] = 0.5; p.route(0, 'mod5:speed', 0.25);
    p.capture();
    expect(body(p)).toBe("let sine = lfo('sine', 0.2, 0.5)\nlet wander = lfo('wander', mod(1.5, sine(0.25)))\n\nosc(mod(20, sine(0.18), wander(0.1), [0.5, 120, 'log']), mod(0.1, [-1, 1, 'sync'])).rotate(mute(0.2, wander(0.3), [-3.1416, 3.1416]))/*off .scale(1.5)*/.out()");
    expect(p.message).toBe('captured 1 value, 4 connections, 2 modulators, 1 mute, 1 bypass');
    expect(p.save()).toBe(p.text);
    const text = p.text, undo = p.canUndo; p.capture();
    expect(p.text).toBe(text); expect(undo).toBe(true); expect(p.message).toBe('the code already has everything');
  });
  it('taking things away is captured too', () => {
    const code = "let sine = lfo('sine', 0.2)\nosc(mod(12, sine(0.2))).rotate(1)/*off*/.out()";
    const p = new Patch(code);
    p.disconnect(0, key(p, 'osc')); p.select(nth(p, 'rotate')); p.bypass();
    expect(new Patch(p.save()).routes.size).toBe(0);
    expect(new Patch(p.save()).off.size).toBe(0);
    p.capture();
    expect(body(p)).toBe("let sine = lfo('sine', 0.2)\nosc(12).rotate(1).out()");
    p.undo();
    expect(p.text).toBe(code); expect(p.routes.size).toBe(0); // the text goes back; what you hear stays
  });
  it('keeps your own writing: only what changed is rewritten', () => {
    const p = new Patch("let up = lfo(p => p * 2 /* mine */, 0.5) // fast\nosc().color( mod( 12.00, up( 0.20 ), [-1,2] ), 0.1 ).out()"), n = nth(p, 'color');
    p.rates[6] = 2; p.set(n, n.params[1], 0.3); p.capture();
    expect(body(p)).toBe("let up = lfo(p => p * 2 /* mine */, 2) // fast\nosc().color( mod( 12.00, up( 0.20 ), [-1,2] ), 0.3 ).out()");
    p.set(nth(p, 'color'), nth(p, 'color').params[0], 9); p.capture();
    expect(p.text).toContain('mod( 9, up( 0.20 ), [-1,2] )');
  });
  it('fills in arguments you left out', () => {
    const p = new Patch('let up = lfo()\nosc().out()'); p.route(6, key(p, 'osc', 1), 0.2); p.amounts[6] = 0.5; p.capture();
    expect(body(p)).toBe("let up = lfo('sine', 0.2, 0.5)\nosc(60, mod(0.1, up(0.2), [-1, 1, 'speed'])).out()");
  });
  it('code starting with a bracket isn’t swallowed by the line above it', () => {
    const p = new Patch('(osc(1)).out()'); p.route(0, key(p, 'osc'), 0.2); p.capture();
    expect(() => run(p, new Motion(p))).not.toThrow();
    expect(p.text).toContain("0.2);\n");
  });
  it('keeps the selection and what’s moving where it is', () => {
    const r = play('osc(12).out()'); r.p.route(0, key(r.p, 'osc'), 0.5); r.p.select(nth(r.p, 'osc'));
    for (let i = 0; i < 60; i++) r.step();
    const before = r.m.value(key(r.p, 'osc')), sel = r.p.sel; r.p.capture(); run(r.p, r.m); r.step(0.0001);
    expect(r.p.sel).toBe(sel); expect(r.m.value(key(r.p, 'osc'))).toBeCloseTo(before, 1);
  });
  it('a bypassed function still moves, duplicates and deletes in its comment', () => {
    const p = new Patch('osc(1)/*off .rotate(1)*/.scale(2).out()');
    expect(p.off.size).toBe(1); expect(p.running()).not.toContain('rotate');
    p.select(nth(p, 'rotate')); p.shift(1); expect(p.text).toBe('osc(1).scale(2)/*off .rotate(1)*/.out()'); expect(p.off.size).toBe(1);
    p.duplicate(); expect(p.baked()).toBe('osc(1).scale(2)/*off .rotate(1)*/.rotate(1).out()');
    p.remove(); p.select(nth(p, 'rotate')); p.remove(); expect(p.text).toBe('osc(1).scale(2).out()');
  });
  it('bypasses nest, with comments inside them, and come back exactly', () => {
    const code = 'osc(1)\n  .modulate(noise(1) /* mine */ .rotate(1).hue(1)) // end\n  .scale(2).out()';
    const p = new Patch(code);
    for (const n of ['rotate', 'hue', 'modulate']) p.off.add(nth(p, n).id);
    p.capture();
    expect(p.text).toBe('osc(1)\n  /*off .modulate(noise(1) (* mine *) (*off .rotate(1)*)(*off .hue(1)*))*/ // end\n  .scale(2).out()');
    const q = new Patch(p.text); expect(q.off.size).toBe(3); expect(q.save()).toBe(p.text);
    q.off.delete(nth(q, 'modulate').id); q.set(nth(q, 'rotate'), nth(q, 'rotate').params[0], 2); q.capture();
    expect(q.text).toBe(code.replace('.rotate(1).hue(1)', '/*off .rotate(2)*//*off .hue(1)*/'));
    q.off.clear(); q.capture(); expect(q.text).toBe(code.replace('rotate(1)', 'rotate(2)'));
  });
  it('a comment that isn’t one call stays a comment', () => {
    for (const code of ['osc(1)/*off .rotate(1).scale(2)*/.out()', 'osc(1)/*off .we go*/.out()', '/*off .x()*/\nosc(1).out()', 'osc("/*off .rotate(1)*/").out()']) {
      const p = new Patch(code); expect(p.off.size).toBe(0); p.capture(); expect(p.text).toBe(code);
    }
  });
  it('bypasses and mutes written the old way are read, and rewritten', () => {
    const p = new Patch("let sine = lfo('sine')\nosc(1).rotate(mod.off(1, sine(0.2)))/*off*/.out()");
    expect([p.off.size, p.muted.size]).toEqual([1, 1]); p.capture();
    expect(body(p)).toBe("let sine = lfo('sine')\nosc(1)/*off .rotate(mute(1, sine(0.2), [-3.1416, 3.1416]))*/.out()");
  });
  it('a copy takes the modulation in the code with it', () => {
    const p = new Patch('osc(1).rotate(mod(1, sine(0.2))).out()');
    p.select(nth(p, 'rotate')); p.route(0, key(p, 'rotate'), 0.4); p.duplicate();
    expect([...p.routes.values()]).toEqual([0.4, 0.4]);
  });
  it('the definitions come with the modulation, and go with it', () => {
    const p = new Patch('osc(1).out()'); p.route(0, key(p, 'osc'), 0.2); p.capture();
    expect(p.text).toContain('function lfo('); const text = p.text; p.capture(); expect(p.text).toBe(text);
    p.type(text.replace(/^let.*\n/, '').replace(/osc\(.*\)\.out/, 'osc(1).out')); p.capture(); expect(p.text).not.toContain('function lfo(');
  });
  it('a range in the code is the fader’s range', () => {
    const p = new Patch("let sine = lfo()\nosc(1).rotate(mod(1, sine(0.1), [0, 2])).out()"), m = new Motion(p), s = new Surface(p, m);
    p.select(nth(p, 'rotate')); s.key(15, 2, true, 0); expect(p.base(nth(p, 'rotate'), nth(p, 'rotate').params[0])).toBe(2);
    p.capture(); expect(p.text).toContain('mod(2, sine(0.1), [0, 2])');
  });
  it('what a speed has to make up for goes when the frequency stops moving', () => {
    const p = new Patch('osc(12, 0.3).out()'); p.route(0, key(p, 'osc'), 0.2); p.capture();
    expect(p.text).toContain("mod(0.3, [-1, 1, 'sync'])");
    p.disconnect(0, key(p, 'osc')); p.capture(); expect(body(p)).toContain('osc(12, 0.3).out()');
  });
  it('survives a long random session: what’s captured is what was playing', () => {
    let seed = 11;
    const r = (n: number) => { seed = (seed * 16807) % 2147483647; return seed % n; };
    const state = (p: Patch) => ({ routes: [...p.routes].map(([k, d]) => [k, +d.toPrecision(3)]).sort(), off: [...p.off].sort(), values: p.tree.nodes.flatMap((n) => n.params.map((q) => +p.base(n, q).toPrecision(3))), muted: [...p.muted].filter((id) => p.byId(id)!.params.some((q) => p.routed(`${id}:${q.name}`))).sort(), rates: p.rates, amounts: p.amounts });
    for (const start of [START, "let up = lfo(p => p, mod(0.3, sine(0.2)))\n" + START]) {
      const p = new Patch(start);
      for (let i = 0; i < 250; i++) {
        p.select(p.tree.nodes[r(p.tree.nodes.length)]);
        const n = p.node!, q = n.params[r(Math.max(1, n.params.length))], m = r(p.mods.length);
        [() => p.insert(PALETTE[r(15)]), () => p.duplicate(), () => p.remove(), () => p.remove(), () => p.remove(), () => p.shift(1), () => p.replaceSource(SOURCES[r(6)]), () => p.bypass(),
          () => { if (q?.knob) p.set(n, q, r(100) / 10); }, () => { if (q?.knob) p.toggleRoute(m, keyOf(n, q)); }, () => p.toggleRoute(m, `mod${r(p.mods.length)}:speed`),
          () => { p.rates[m] = (r(70) + 1) / 10; }, () => { p.amounts[m] = r(11) / 10; }, () => { if (!p.muted.delete(n.id)) p.muted.add(n.id); }, () => p.undo()][r(15)]();
        const fresh = new Patch(p.save());
        expect(fresh.save()).toBe(p.save());
        expect(fresh.baked().trim()).toBe(p.baked().trim());
        if (i % 10 === 0) {
          const before = state(p), ids = p.tree.nodes.map((x) => x.id); p.capture();
          expect(state(p)).toEqual(before);
          expect(p.tree.nodes.map((x) => x.id)).toEqual(ids);
          expect(p.save()).toBe(p.text);
          marksOf(p); new Patch(p.running());
        }
      }
    }
  });
});

describe('the code shows what the controls act on', () => {
  const p = new Patch("let up = lfo(p => p, 0.5)\nosc(mod(12, up(0.2), sine(0.1)), 0.1).out()");
  const text = (kind: string) => marksOf(p).filter((m) => m.kind === kind).map((m) => m.text ?? p.text.slice(m.from, m.to));
  it('the chosen modulator’s line and where it’s used', () => {
    p.selectMod(6);
    expect(text('target')).toEqual(['up(0.2)', 'let up = lfo(p => p, 0.5)']);
    p.rates[6] = 2; p.touched = 'mod6:speed';
    expect(text('touched')).toEqual(['0.5']); expect(text('value')).toEqual(['→2']);
  });
  it('clicking a modulator’s line chooses it on the modulation page', () => {
    const s = new Surface(p, new Motion(p)); s.go(1); s.key(0, 7, true, 0); s.key(0, 7, false, 1);
    s.cursor(5); expect(p.mod).toBe(6); s.frame(2); s.key(15, 2, true, 3);
    expect(p.depth(6, key(p, 'osc'))).toBe(0.5);
    s.cursor(p.text.indexOf('osc') + 1); expect(p.mod).toBe(6); // a function: the modulator stays chosen
  });
});
