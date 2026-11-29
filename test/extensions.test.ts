import { describe, expect, it } from 'vitest';
import { defs, snippet } from '../src/defs';
import { Motion } from '../src/motion';
import { keyOf, Patch } from '../src/patch';

// the patch that asked for this
const CODE = `await loadScript("https://cdn.example/hydra-fractals.js")

//oS.setLinear()

src(o0)
	.scale(.75)
	.add(noise(2,1),.4)
	.invert()
	.inversionX()
	.mirrorXX(0.1)
	.blend(o0,.3)
	.out()
`;
const names = (p: Patch) => p.tree.nodes.map((n) => n.name).join(' ');
const at = (p: Patch, name: string) => p.tree.nodes.find((n) => n.name === name)!;

describe('code that uses an extension', () => {
  it('before it loads: the whole chain is there, its functions untouched', () => {
    const p = new Patch(CODE);
    expect(names(p)).toBe('src scale add noise invert inversionX mirrorXX blend');
    expect(at(p, 'mirrorXX').params.map((q) => [q.knob, q.text])).toEqual([[false, '0.1']]);
    expect(p.running()).toContain('.mirrorXX(0.1)');
  });
  it('a saved session keeps its routes and values through the time before it loads', () => {
    defs.add({ name: 'lateOne', type: 'coord', inputs: [{ name: 'pos', type: 'float', default: 0 }] });
    const q = new Patch('src(o0).lateOne(0.1).blend(o0,.3).out()');
    const saved = (() => { const n = at(q, 'lateOne'), b = at(q, 'blend'); q.set(n, n.params[0], 0.7); q.routes.set(`1>${keyOf(n, n.params[0])}`, 0.2); q.routes.set(`2>${keyOf(b, b.params[0])}`, 0.3); return q.save(); })();
    const p = new Patch(saved.replaceAll('lateOne', 'laterX')); // not known yet
    const again = new Patch(p.save()); // autosaved and reloaded meanwhile
    again.insert('.rotate(0.2)'); // and even edited
    defs.add({ name: 'laterX', type: 'coord', inputs: [{ name: 'pos', type: 'float', default: 0 }] });
    again.refresh();
    const n = at(again, 'laterX'), b = at(again, 'blend');
    expect(again.base(n, n.params[0])).toBe(0.7);
    expect(again.routes.get(`1>${keyOf(n, n.params[0])}`)).toBe(0.2);
    expect(again.routes.get(`2>${keyOf(b, b.params[0])}`)).toBe(0.3);
    again.undo();
    expect(again.routes.size).toBe(2);
  });
  it('once it loads: parameters appear, ids stay', () => {
    const p = new Patch(CODE);
    p.select(at(p, 'blend'));
    const ids = p.tree.nodes.map((n) => n.id).join();
    defs.add({ name: 'mirrorXX', type: 'coord', inputs: [{ name: 'pos', type: 'float', default: 0 }, { name: 'coverage', type: 'float', default: 1 }] });
    p.refresh();
    expect(p.tree.nodes.map((n) => n.id).join()).toBe(ids);
    expect(p.node!.name).toBe('blend');
    expect(at(p, 'mirrorXX').params.map((q) => q.knob)).toEqual([true, true]);
    expect(p.text).toBe(CODE);
  });
  it('unknown functions can be moved, duplicated, bypassed and deleted', () => {
    const p = new Patch(CODE);
    p.select(at(p, 'inversionX')); p.bypass();
    expect(p.running()).not.toContain('inversionX');
    p.shift(-1); p.duplicate(); p.remove(); p.remove();
    expect(p.text).not.toContain('inversionX');
    while (p.canUndo) p.undo();
    expect(p.text).toBe(CODE);
  });
  it('sources made by plain functions, getters, and abbreviations', () => {
    const p = new Patch('text("hi", {font: "serif"}).scale(2).hsv.hOffset(0.1).out()\nosc().add(text("x").rotate(1)).out(o1)\nfetchIt().then(x => x)\nMath.max(1).toFixed(2)');
    expect(names(p)).toBe('text scale hsv.hOffset osc add text rotate');
    p.select(at(p, 'hsv.hOffset')); p.shift(-1);
    expect(p.text).toContain('text("hi", {font: "serif"}).hsv.hOffset(0.1).scale(2).out()');
    defs.alias('s', defs.source('solid')!); defs.alias('s', defs.method('scale')!);
    const q = new Patch('s(1,0,0).s(2).out()');
    expect(q.tree.nodes.map((n) => n.params[0].name)).toEqual(['r', 'amount']);
  });
});

describe('definitions', () => {
  it('defining the same function again changes nothing; private names are ignored', () => {
    const d = { name: 'twice', type: 'color' as const, inputs: [], glsl: 'return _c0;' };
    defs.add(d); const v = defs.version;
    defs.add({ ...d }); defs.add({ ...d, name: '_glsl_ext_NODE_1' });
    expect(defs.version).toBe(v);
  });
  it('odd defaults never become faders that would write NaN', () => {
    defs.add({ name: 'odd', type: 'color', inputs: [{ name: 'v', type: 'vec4', default: 1 }, { name: 'late', type: 'float', default: 1 }, { name: 'none', type: 'float', default: undefined as any }] });
    const p = new Patch('osc().odd().out()');
    expect(at(p, 'odd').params.map((q) => q.knob)).toEqual([false, false, false]);
    new Motion(p).tick(0.1, 0);
    expect(p.running()).not.toContain('NaN');
  });
  it('a default that is an object (circular, even) is fine', () => {
    const o: any = {}; o.self = o;
    defs.add({ name: 'sharp', type: 'src', inputs: [{ name: '_tex0', type: 'sampler2D', default: o }, { name: 'amp', type: 'float', default: 1 }] });
    expect(at(new Patch('sharp(o1, 2).out()'), 'sharp').params.map((q) => q.knob)).toEqual([false, true]);
    expect(at(new Patch('sharp().out()'), 'sharp').params.map((q) => q.knob)).toEqual([false, false]);
  });
  it('snippets are valid for every kind', () => {
    for (const type of ['src', 'coord', 'color', 'combine', 'combineCoord'] as const) {
      const d = { name: `kind_${type}`, type, inputs: [{ name: 'amount', type: 'float', default: 1 }] };
      defs.add(d);
      const p = new Patch('osc().out()');
      if (type === 'src') p.replaceSource(snippet(d)); else p.insert(snippet(d));
      expect(p.node!.def.type).toBe(type);
      expect(p.node!.params[0].knob).toBe(true);
    }
  });
});
