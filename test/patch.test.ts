import { describe, expect, it } from 'vitest';
import { PALETTE, SOURCES, START } from '../src/config';
import { defs } from '../src/defs';
import { marksOf } from '../src/marks';
import { keyOf, Patch } from '../src/patch';
import type { Node } from '../src/tree';

const nth = (p: Patch, name: string, i = 0) => p.tree.nodes.filter((n) => n.name === name)[i];
const pick = (p: Patch, name: string, i = 0) => { const n = nth(p, name, i); p.select(n); return n; };
const src = (p: Patch, n: Node) => p.text.slice(n.at, n.end);
const param = (n: Node, name: string) => n.params.find((q) => q.name === name)!;
const chainOf = (p: Patch) => p.chain!.nodes.map((n) => n.name).join(' ');

describe('reading code', () => {
  it('reads nested chains with named parameters', () => {
    const p = new Patch(START);
    expect(chainOf(p)).toBe('osc modulateScale add modulateScale rotate mult');
    const mask = nth(p, 'mask');
    expect(mask.child!.nodes.map((n) => n.name)).toEqual(['shape', 'scale', 'repeat']);
    p.select(mask.child!.nodes[0]);
    expect(p.path.map((n) => n.name)).toEqual(['add', 'mask']);
    expect(p.columns().length).toBe(30);
  });
  it('leaves code that isn’t a plain number alone', () => {
    const p = new Patch('const spd = 0.1\nosc(20, spd, 0.8).color([1,.5].fast(2), () => time, -0.4).out()');
    expect(nth(p, 'osc').params.map((q) => q.knob)).toEqual([true, false, true]);
    expect(nth(p, 'color').params.map((q) => q.knob)).toEqual([false, false, true, true]);
  });
  it('finds chains in variables and several outputs, but not in loops or functions', () => {
    const p = new Patch('const n = noise(3)\nosc().modulate(n).out(o0)\nvoronoi().out(o1)\nfor (let i=0;i<2;i++) shape(i).out(o2)\nconst f = () => gradient(1)');
    expect(p.tree.roots.map((r) => r.nodes[0].name)).toEqual(['noise', 'osc', 'voronoi']);
  });
  it('accepts code with no Hydra in it, and empty code', () => {
    for (const code of ['', 'speed = 2']) {
      const p = new Patch(code);
      p.insert('.rotate(1)'); p.duplicate(); p.remove(); p.shift(1); p.bypass(); p.replaceSource('osc()'); p.capture();
      expect(p.text).toBe(code);
    }
  });
  it('isn’t confused by names like constructor', () => {
    expect(() => new Patch('constructor(1).toString(2)\nosc().constructor(3)')).not.toThrow();
  });
});

describe('structure edits change only their own text', () => {
  const code = '// top\nosc(8) // first\n  .rotate(0.1) // second\n  /* third */ .scale(2)\n  .out(o0)';
  it('moves, and moves back, keeping comments', () => {
    const p = new Patch(code);
    pick(p, 'scale'); p.shift(-1);
    expect(chainOf(p)).toBe('osc scale rotate');
    for (const c of ['// top', '// first', '// second', '/* third */']) expect(p.text).toContain(c);
    p.shift(1);
    expect(p.text).toBe(code);
  });
  it('deleting one function keeps its neighbours’ trailing comments', () => {
    const p = new Patch(code);
    pick(p, 'rotate'); p.remove();
    expect(p.text).toContain('osc(8) // first');
    expect(chainOf(p)).toBe('osc scale');
  });
  it('inserting before a trailing comment doesn’t get commented out', () => {
    const p = new Patch(code);
    pick(p, 'osc'); p.insert('.hue(0.1)');
    expect(chainOf(p)).toBe('osc hue rotate scale');
    expect(p.node!.name).toBe('hue');
  });
  it('works through brackets', () => {
    for (const verb of ['remove', 'duplicate', 'bypass'] as const) {
      const p = new Patch('((osc(1)).rotate(2)).scale(3).out()');
      pick(p, 'scale'); p[verb](); new Patch(p.running());
      pick(p, 'rotate'); p[verb](); new Patch(p.running());
    }
    const p = new Patch('((osc(1)).rotate(2)).scale(3).out()');
    pick(p, 'rotate'); p.shift(1);
    expect(chainOf(p)).toBe('osc scale rotate');
  });
  it('a source can be replaced but not bypassed, moved, duplicated or deleted', () => {
    const p = new Patch(START);
    pick(p, 'shape', 1); p.bypass(); p.shift(1); p.duplicate(); p.remove();
    expect(p.text).toBe(START);
    p.replaceSource('voronoi(5)');
    expect(p.text).toContain('.mask(voronoi(5).scale(3)');
    expect(p.node!.name).toBe('voronoi');
  });
  it('every palette and source entry is real Hydra', () => {
    for (const c of PALETTE) { const p = new Patch('osc().out()'); p.insert(c); expect(p.tree.nodes.length, c).toBeGreaterThan(1); expect(defs.method(p.node!.name), c).toBeTruthy(); }
    for (const c of SOURCES) { const p = new Patch('osc().rotate(1).out()'); p.replaceSource(c); expect(chainOf(p), c).toMatch(/^\w+ rotate$/); }
    expect(PALETTE.length).toBeLessThanOrEqual(15);
    expect(SOURCES.length).toBeLessThanOrEqual(6);
  });
  it('survives a long random session, and undo brings everything back', () => {
    let seed = 7;
    const r = (n: number) => { seed = (seed * 16807) % 2147483647; return seed % n; };
    for (const start of [START, code]) {
      const p = new Patch(start);
      let edits = 0;
      for (let i = 0; i < 150; i++) {
        p.select(p.tree.nodes[r(p.tree.nodes.length)]);
        const before = p.text;
        [() => p.insert(PALETTE[r(15)]), () => p.duplicate(), () => p.remove(), () => p.remove(), () => p.shift(1), () => p.shift(-1), () => p.replaceSource(SOURCES[r(6)]), () => p.bypass()][r(8)]();
        if (p.text !== before) edits++;
        new Patch(p.running()); new Patch(p.baked()); // both must stay valid code
        expect(new Set(p.tree.nodes.map((n) => n.id)).size).toBe(p.tree.nodes.length);
      }
      expect(edits).toBeGreaterThan(60);
      while (p.canUndo) p.undo();
      expect(p.text).toBe(start);
      expect(p.off.size).toBe(0);
    }
  });
});

describe('values', () => {
  it('stay out of the code until captured, then change only that number', () => {
    const p = new Patch(START);
    const n = nth(p, 'scale', 1);
    p.set(n, n.params[0], 2.5);
    expect(p.text).toBe(START);
    p.capture();
    expect(p.text).toBe(START.replace('scale(1,-1)', 'scale(2.5,-1)'));
    expect(p.moved.size).toBe(0);
    p.undo();
    expect(p.text).toBe(START);
  });
  it('unwritten arguments are written with the defaults before them', () => {
    for (const [code, want] of [
      ['shape(60).out()', 'shape(60, 0.3, 0.5).out()'], ['shape().out()', 'shape(3, 0.3, 0.5).out()'],
      ['shape((60)).out()', 'shape((60), 0.3, 0.5).out()'], ['shape(60,).out()', 'shape(60, 0.3, 0.5).out()'],
      ['shape(60 // a, b\n).out()', 'shape(60 // a, b\n, 0.3, 0.5).out()'],
    ]) {
      const p = new Patch(code), n = nth(p, 'shape');
      p.set(n, param(n, 'smoothing'), 0.5); p.capture();
      expect(p.text.replace(/,\s*/g, ', ')).toBe(want.replace(/,\s*/g, ', '));
    }
  });
  it('a combining function’s amount is never mistaken for its source', () => {
    const p = new Patch('osc().blend(o1).out()'), n = nth(p, 'blend');
    p.set(n, param(n, 'amount'), 0.25); p.capture();
    expect(p.text).toBe('osc().blend(o1, 0.25).out()');
    expect(nth(new Patch('osc().blend().out()'), 'blend').params[0].knob).toBe(false);
  });
  it('capture with nothing moved changes nothing', () => {
    const p = new Patch(START); p.capture();
    expect(p.text).toBe(START);
    expect(p.canUndo).toBe(false);
  });
  it('a number you retype wins over the grid’s; others stay', () => {
    const p = new Patch('osc(12, 0.1).rotate(0.2).out()');
    const osc = nth(p, 'osc');
    p.set(osc, osc.params[0], 50); p.set(osc, osc.params[1], 0.9);
    p.type('osc(20, 0.1).rotate(0.2).out()');
    expect(p.moved.get(keyOf(osc, osc.params[0]))).toBeUndefined();
    expect(p.moved.get(keyOf(osc, osc.params[1]))).toBe(0.9);
  });
});

describe('identity: routes follow their function', () => {
  const route = (p: Patch, n: Node) => { const k = `0>${keyOf(n, n.params[0])}`; p.routes.set(k, 2); return () => { const id = [...p.routes.keys()][0]?.slice(2).split(':')[0]; const m = p.byId(id ?? ''); return m && src(p, m); }; };
  const two = 'osc(1).rotate(0.1).scale(2).rotate(0.2).out()';
  it('when moved', () => { const p = new Patch(two); const at = route(p, pick(p, 'rotate', 1)); p.shift(-1); p.shift(-1); expect(chainOf(p)).toBe('osc rotate rotate scale'); expect(at()).toBe('rotate(0.2)'); expect(p.node).toBe(p.chain!.nodes[1]); });
  it('when the same function is typed in before it', () => { const p = new Patch(two); const at = route(p, nth(p, 'rotate')); p.type(two.replace('.rotate(0.1)', '.rotate(0.15).rotate(0.1)')); expect(at()).toBe('rotate(0.1)'); });
  it('when its own number is retyped', () => { const p = new Patch(two); const at = route(p, nth(p, 'rotate', 1)); p.type(two.replace('0.2', '0.7')); expect(at()).toBe('rotate(0.7)'); });
  it('when it is cut and pasted elsewhere', () => { const p = new Patch(two); const at = route(p, nth(p, 'scale')); p.type('osc(1).rotate(0.1).rotate(0.2).scale(2).out()'); expect(at()).toBe('scale(2)'); });
  it('not onto a different function whose name starts the same', () => { const p = new Patch('osc().scroll(1).out()'); route(p, nth(p, 'scroll')); p.type('osc().scrollX(1).out()'); expect(p.routes.size).toBe(0); });
  it('duplicated, along with the values; the original keeps its own', () => {
    const p = new Patch(two); const n = pick(p, 'rotate'); const at = route(p, n);
    p.set(n, n.params[0], 1.5); p.duplicate();
    expect(p.node!.id).not.toBe(n.id);
    expect(p.base(p.node!, p.node!.params[0])).toBe(1.5);
    expect(p.routes.size).toBe(2); expect(at()).toBe('rotate(0.1)');
  });
  it('goes when the function goes, comes back with undo', () => { const p = new Patch(two); const at = route(p, pick(p, 'scale')); p.remove(); expect(p.routes.size).toBe(0); p.undo(); expect(at()).toBe('scale(2)'); });
});

describe('saving', () => {
  it('brings back code, values, bypasses, routes and speeds, and is still plain code', () => {
    const p = new Patch(START);
    const n = nth(p, 'noise', 1);
    p.set(n, n.params[0], 7); pick(p, 'rotate', 2); p.bypass();
    p.routes.set(`5>${keyOf(n, n.params[0])}`, 0.4); p.routes.set('0>mod1:speed', 0.1); p.rates[2] = 3; p.amounts[1] = 0.5;
    const q = new Patch(p.save());
    expect(q.save()).toBe(p.save());
    expect(q.text).toBe(p.text.replace(/\n$/, '') + '\n');
    expect(q.baked()).toBe(p.baked());
    expect(q.rates[2]).toBe(3);
    expect(q.amounts[1]).toBe(0.5);
    expect(q.routes.has('0>mod1:speed')).toBe(true);
  });
  it('finds its functions again when the saved file was edited elsewhere', () => {
    const p = new Patch('osc(1).rotate(0.1).rotate(0.2).out()');
    p.routes.set(`0>${keyOf(nth(p, 'rotate', 1), nth(p, 'rotate', 1).params[0])}`, 0.2);
    const q = new Patch(p.save().replace('osc(1)', '// hello\nosc(100, 0.5).hue(0.1)'));
    expect(q.routes.get(`0>${keyOf(nth(q, 'rotate', 1), nth(q, 'rotate', 1).params[0])}`)).toBe(0.2);
  });
  it('still opens sessions saved by the first version', () => {
    const q = new Patch('osc(1).rotate(0.1).out()\n// hydra_grid {"moved":[["1:angle",2]],"off":[1],"routes":[["0>0:frequency",3]],"speeds":[3,1,1,2,2,0]}');
    expect(q.base(nth(q, 'rotate'), nth(q, 'rotate').params[0])).toBe(2);
    expect(q.off.size).toBe(1);
    expect([...q.routes.values()]).toEqual([0.5]);
    expect(q.rates).toEqual([2, 0.2, 0.2, 0.6, 0.6, 0.05]);
  });
  it('opens plain code, and ignores a damaged state line', () => {
    expect(new Patch('osc().out()').text).toBe('osc().out()');
    expect(() => new Patch('osc().out()\n// hydra_grid {broken')).not.toThrow();
    expect(() => new Patch('osc().out()\n// hydra_grid {"moved":[["9:x",1],["0:frequency","no"]],"routes":[["99>0:frequency",2]],"off":[44]}')).not.toThrow();
  });
  it('a file that doesn’t parse leaves the current patch alone', () => {
    const p = new Patch(START);
    expect(() => p.load('osc(')).toThrow();
    expect(p.text).toBe(START);
  });
});

describe('marks in the code', () => {
  it('marks the selected function, the touched number, waiting values and routes', () => {
    const p = new Patch(START);
    const n = pick(p, 'shape', 1);
    p.set(n, n.params[0], 9); p.set(n, n.params[1], 0.8); p.touched = keyOf(n, n.params[0]);
    p.routes.set(`0>${keyOf(n, n.params[0])}`, 1);
    const m = marksOf(p);
    const text = (kind: string) => m.filter((x) => x.kind === kind).map((x) => x.text ?? p.text.slice(x.from, x.to));
    expect(text('selected')).toEqual(['shape(60)']);
    expect(text('touched')).toEqual(['60']);
    expect(text('modulated')).toEqual(['60']);
    expect(text('value')).toEqual([' ∿', '→9', ' radius→0.8']);
  });
  it('clicking in the code selects the innermost function', () => {
    const p = new Patch(START);
    const at = (s: string, plus = 2) => { p.selectAt(p.text.lastIndexOf(s) + plus); return src(p, p.node!); };
    expect(at('noise(2)')).toBe('noise(2)');
    expect(at('.mult(')).toMatch(/^mult/);
    expect(at('repeat(5,5)', 8)).toBe('repeat(5,5)');
  });
});
