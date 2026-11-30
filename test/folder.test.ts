import { describe, expect, it } from 'vitest';
import { Folder } from '../src/folder';
import { Presets } from '../src/presets';

const memory = () => { const m = new Map<string, string>(); return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } }; };
function disk(files: Record<string, string> = {}, name = 'sketches') {
  const d = {
    name, files, broken: false, slow: 0,
    async *values() { if (d.broken) throw new Error('gone'); for (const [n, t] of Object.entries(files)) yield { kind: 'file', name: n, getFile: async () => ({ text: async () => t }) }; yield { kind: 'directory', name: 'sub.js' }; },
    getFileHandle: async (n: string) => ({ createWritable: async () => { if (d.broken) throw new Error('gone'); let s = ''; return { write: async (t: string) => { await new Promise((r) => setTimeout(r, d.slow)); s = t; }, close: async () => { files[n] = s; } }; } }),
    removeEntry: async (n: string) => { if (d.broken) throw new Error('gone'); delete files[n]; },
  };
  return d;
}
function rig(store = memory()) {
  const r = { now: 'a()', said: [] as string[], store, presets: null as unknown as Presets, folder: null as unknown as Folder };
  r.presets = new Presets({ text: () => r.now, state: () => r.now, play: (t) => { r.now = t; } }, store);
  r.folder = new Folder(r.presets, store, (m) => r.said.push(m));
  return { ...r, save: async (i: number, t: string) => { r.now = t; r.presets.save(i); await r.folder.done(); }, set: (t: string) => { r.now = t; } };
}

describe('presets folder', () => {
  it('opening one writes what was only in the browser, and reads what’s there', async () => {
    const r = rig(), d = disk({ '003.js': 'c()', 'notes.txt': 'x', '.hidden.js': 'x' }); await r.save(0, 'a()');
    await r.folder.open(d, true);
    expect(d.files).toMatchObject({ '001.js': 'a()', '003.js': 'c()' }); expect(r.presets.get(2)).toBe('c()'); expect(r.folder.waiting).toBe(0);
    expect(Object.keys(d.files).length).toBe(4);
  });
  it('each save, clear and undo is a file change', async () => {
    const r = rig(), d = disk(); await r.folder.open(d, true);
    await r.save(4, 'e()'); expect(d.files).toEqual({ '005.js': 'e()' });
    r.presets.clear(4); await r.folder.done(); expect(d.files).toEqual({});
    r.presets.undo(); await r.folder.done(); expect(d.files).toEqual({ '005.js': 'e()' });
  });
  it('sketches from elsewhere fill empty places, stay there, and keep their names', async () => {
    const r = rig(), d = disk({ 'zebra.js': 'z()', 'apple.js': 'p()', '001-intro.js': 'i()', '2026.js': 'y()' }); await r.folder.open(d, true);
    expect([0, 1, 2, 3].map((i) => r.presets.get(i))).toEqual(['i()', 'y()', 'p()', 'z()']);
    d.files['aaa.js'] = 'new()'; await r.folder.refresh();
    expect([0, 1, 2, 3, 4].map((i) => r.presets.get(i))).toEqual(['i()', 'y()', 'p()', 'z()', 'new()']);
    await r.save(2, 'p2()'); expect(d.files['apple.js']).toBe('p2()');
  });
  it('nothing is lost when both have a preset in the same place', async () => {
    const r = rig(), d = disk({ '001.js': 'theirs()' }); await r.save(0, 'ours()');
    const said = await r.folder.open(d, true);
    expect(r.presets.get(0)).toBe('theirs()'); expect(r.presets.get(1)).toBe('ours()'); expect(d.files['002.js']).toBe('ours()');
    expect(r.presets.now).toBe(1); expect(said).toContain('1 of yours moved');
  });
  it('another folder is another bank: nothing is copied into it', async () => {
    const r = rig(), a = disk({}, 'a'), b = disk({ '001.js': 'b()' }, 'b'); await r.folder.open(a, true); await r.save(0, 'a()'); await r.save(1, 'a2()');
    await r.folder.open(b, true); expect(b.files).toEqual({ '001.js': 'b()' }); expect([r.presets.get(0), r.presets.get(1)]).toEqual(['b()', null]);
    await r.folder.open(a, true); expect(r.presets.get(1)).toBe('a2()');
  });
  it('outside edits and deletions show up', async () => {
    const r = rig(), d = disk(); await r.folder.open(d, true); await r.save(0, 'a()'); await r.save(1, 'b()');
    d.files['001.js'] = 'edited()'; delete d.files['002.js']; await r.folder.refresh();
    expect([r.presets.get(0), r.presets.get(1)]).toEqual(['edited()', null]); expect(Object.keys(d.files)).toEqual(['001.js']);
  });
  it('after a restart, what was saved before reconnecting is written then', async () => {
    const s = memory(), d = disk(), r = rig(s); await r.folder.open(d, true); await r.save(0, 'a()');
    const q = rig(s); expect(q.presets.get(0)).toBe('a()'); await q.save(0, 'a2()'); await q.save(3, 'd()'); expect(q.folder.waiting).toBe(2);
    expect(d.files).toEqual({ '001.js': 'a()' });
    await q.folder.open(d, false); expect(d.files).toEqual({ '001.js': 'a2()', '004.js': 'd()' });
  });
  it('changed in both places meanwhile: both are kept', async () => {
    const s = memory(), d = disk(), r = rig(s); await r.folder.open(d, true); await r.save(0, 'a()');
    const q = rig(s); await q.save(0, 'ours()'); d.files['001.js'] = 'theirs()'; await q.folder.open(d, false);
    expect(d.files).toEqual({ '001.js': 'theirs()', '002.js': 'ours()' });
  });
  it('a deletion before reconnecting happens then, unless it was edited there', async () => {
    for (const edited of [false, true]) {
      const s = memory(), d = disk(), r = rig(s); await r.folder.open(d, true); await r.save(0, 'a()');
      const q = rig(s); q.presets.clear(0); if (edited) d.files['001.js'] = 'new()'; await q.folder.open(d, false);
      expect(q.presets.get(0)).toBe(edited ? 'new()' : null); expect(Object.keys(d.files).length).toBe(edited ? 1 : 0);
    }
  });
  it('a folder that fails says so, keeps the preset, and writes it later', async () => {
    const r = rig(), d = disk(); await r.folder.open(d, true); d.broken = true; await r.save(0, 'a()');
    expect(r.said[0]).toContain('not in the folder: gone'); expect(r.presets.get(0)).toBe('a()');
    await r.folder.refresh(); expect(r.presets.get(0)).toBe('a()');
    d.broken = false; await r.folder.refresh(); expect(d.files).toEqual({ '001.js': 'a()' });
  });
  it('a folder that can’t be read at all changes nothing', async () => {
    const r = rig(), d = disk(); await r.save(0, 'a()'); d.broken = true;
    await expect(r.folder.open(d, true)).rejects.toThrow('gone'); expect(r.presets.get(0)).toBe('a()'); expect(r.folder.dir).toBeUndefined();
  });
  it('quick saves end with the last one', async () => {
    const r = rig(), d = disk(); await r.folder.open(d, true); d.slow = 5;
    for (const t of ['1()', '2()', '3()']) { r.set(t); r.presets.save(0); } void r.folder.refresh(); await new Promise((x) => setTimeout(x, 60)); await r.folder.done();
    expect(d.files).toEqual({ '001.js': '3()' }); expect(r.presets.get(0)).toBe('3()');
  });
  it('120 files: the first 112 fit, the rest are untouched', async () => {
    const r = rig(), d = disk(Object.fromEntries(Array.from({ length: 120 }, (_, i) => [`s${i}.js`, `f${i}()`])));
    expect(await r.folder.open(d, true)).toContain('8 files don’t fit'); expect(Object.keys(d.files).length).toBe(120);
  });
});
