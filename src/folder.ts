// Presets as files in a folder on disk. The folder is the truth; the browser keeps a copy, so presets
// work before the folder is reachable (after a reload the browser may want a click first).
import { SLOTS, type Presets, type Store } from './presets';

export interface Dir {
  name: string;
  values(): AsyncIterable<{ kind: string; name: string; getFile?(): Promise<{ text(): Promise<string> }> }>;
  getFileHandle(name: string, o?: { create: boolean }): Promise<{ createWritable(): Promise<{ write(s: string): Promise<void>; close(): Promise<void> }> }>;
  removeEntry(name: string): Promise<void>;
}
const KEY = 'hydra_grid:preset-folder';
const pad = (i: number) => String(i + 1).padStart(3, '0');

export class Folder {
  dir?: Dir;
  /** slot → file name */
  private files = new Map<number, string>();
  /** slots changed here but not in the folder → what the folder had (null: no file, or never in a folder) */
  private dirty = new Map<number, string | null>();
  private queue: Promise<unknown> = Promise.resolve();
  private fresh: boolean; // these presets were never in a folder

  constructor(private presets: Presets, private store?: Store, private say: (m: string) => void = () => {}) {
    let s: any = null;
    try { s = JSON.parse(store?.getItem(KEY) ?? 'null'); } catch { /* damaged, or no storage */ }
    this.fresh = !s;
    this.files = new Map(s?.files ?? []);
    this.dirty = new Map(s?.dirty ?? []);
    presets.onput = (i, before, after) => {
      if (this.fresh && !this.dir) return;
      if (!this.dirty.has(i)) this.dirty.set(i, before);
      if (this.dirty.get(i) === after) this.dirty.delete(i);
      this.keep();
      if (this.dir) void this.flush(i);
    };
  }
  get waiting() { return this.fresh ? 0 : this.dirty.size; }
  /** when every write so far is done */
  done() { return this.queue; }
  private enqueue<T>(f: () => Promise<T>): Promise<T> { const p = this.queue.then(f); this.queue = p.catch(() => {}); return p; }

  /** use a folder: its files are the presets now. Ones not yet in any folder come along. */
  open(dir: Dir, another: boolean): Promise<string> {
    return this.enqueue(async () => {
      const files = await this.read(dir); // if this fails, nothing has changed
      if (this.fresh) for (let i = 0; i < SLOTS; i++) if (this.presets.get(i) !== null) this.dirty.set(i, null);
      if (another) { this.files.clear(); for (const i of this.dirty.keys()) this.dirty.set(i, null); }
      this.fresh = false;
      this.dir = dir;
      return this.merge(dir, files);
    });
  }
  /** files may have been added or edited outside */
  refresh(): Promise<unknown> { return this.enqueue(async () => { if (this.dir) await this.merge(this.dir, await this.read(this.dir)); }).catch((e) => this.say(`presets folder: ${e.message}`)); }

  private async read(dir: Dir) {
    const out = new Map<string, string>();
    for await (const f of dir.values()) if (f.kind === 'file' && /^[^.].*\.js$/i.test(f.name)) out.set(f.name, await (await f.getFile!()).text());
    return new Map([...out].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })));
  }
  private async merge(dir: Dir, found: Map<string, string>): Promise<string> {
    // which file is in which slot: as remembered, else by the number it starts with, else the first empty one
    const at = new Map<number, string>(), left = new Set(found.keys());
    const put = (i: number, name: string) => { at.set(i, name); left.delete(name); };
    for (const [i, name] of this.files) if (left.has(name)) put(i, name);
    for (const name of [...left]) { const i = +(/^(\d{1,3})(?!\d)/.exec(name)?.[1] ?? 0) - 1; if (i >= 0 && i < SLOTS && !at.has(i)) put(i, name); }
    const mine = (i: number) => this.dirty.has(i) && this.presets.get(i) !== null;
    const free = () => Array.from({ length: SLOTS }, (_, i) => i).find((i) => !at.has(i) && !mine(i) && !incoming.has(i));
    const incoming = new Map<number, string>(); // ours that had to move
    for (const name of [...left]) { const i = free(); if (i === undefined) break; put(i, name); }
    this.files = at;
    let moved = 0, stuck = 0;
    for (const [i, base] of [...this.dirty]) {
      const ours = this.presets.get(i), theirs = at.has(i) ? found.get(at.get(i)!)! : null;
      if (ours === theirs) { this.dirty.delete(i); continue; }
      if (theirs === null || theirs === base) continue; // the folder hasn't changed since: ours is newer
      if (ours === null) { this.dirty.delete(i); continue; } // deleted here, edited there: keep it
      const to = free();
      if (to === undefined) { stuck++; continue; } // nowhere to put it: both stay where they are
      incoming.set(to, ours);
      this.dirty.delete(i);
      moved++;
    }
    const wasNow = this.presets.now, playing = this.presets.get(wasNow);
    for (let i = 0; i < SLOTS; i++) if (!this.dirty.has(i)) this.presets.adopt(i, at.has(i) ? found.get(at.get(i)!)! : null);
    for (const [i, text] of incoming) { this.presets.adopt(i, text); this.dirty.set(i, null); if (playing === text) this.presets.point(i); }
    this.keep();
    for (const [i, base] of [...this.dirty]) {
      const theirs = at.has(i) ? found.get(at.get(i)!)! : null;
      if (theirs === null || theirs === base) await this.write(dir, i);
    }
    const n = Array.from({ length: SLOTS }, (_, i) => this.presets.get(i)).filter((t) => t !== null).length;
    return `${n} preset${n === 1 ? '' : 's'} in ${dir.name}${moved ? `, ${moved} of yours moved to free places` : ''}${left.size ? `, ${left.size} files don’t fit` : ''}${stuck ? `, ${stuck} only in the browser: no free place` : ''}`;
  }
  private flush(i: number) {
    return this.enqueue(async () => { if (this.dir && this.dirty.has(i)) await this.write(this.dir, i); })
      .catch((e) => this.say(`preset ${i + 1} is in the browser, but not in the folder: ${e.message}`));
  }
  private async write(dir: Dir, i: number) {
    const text = this.presets.get(i);
    let name = this.files.get(i);
    if (text === null) {
      if (name) { try { await dir.removeEntry(name); } catch (e: any) { if (e.name !== 'NotFoundError') throw e; } this.files.delete(i); }
    } else {
      if (!name) { const used = new Set((await this.read(dir)).keys()); name = `${pad(i)}.js`; for (let k = 2; used.has(name); k++) name = `${pad(i)}-${k}.js`; }
      const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
      await w.write(text);
      await w.close();
      this.files.set(i, name);
    }
    if (this.presets.get(i) === text) this.dirty.delete(i); else this.dirty.set(i, text); // saved again meanwhile
    this.keep();
  }
  private keep() { try { this.store?.setItem(KEY, JSON.stringify({ files: [...this.files], dirty: [...this.dirty] })); } catch { /* the folder has them */ } }
}

// ---- remembering the folder between visits (handles can only be kept in IndexedDB)
const db = () => new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open('hydra_grid', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const kv = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) => { const d = await db(); return new Promise<T>((ok, no) => { const r = f(d.transaction('kv', mode).objectStore('kv')); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); };
export const rememberDir = (dir: Dir) => kv('readwrite', (s) => s.put(dir, 'folder'));
export const recallDir = () => kv<any>('readonly', (s) => s.get('folder')).catch(() => undefined);
