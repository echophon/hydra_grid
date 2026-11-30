// Numbered places to keep patches in. Each is a whole saved patch, as text. No DOM.
export const SLOTS = 112; // rows 0–6 of the presets page
export interface Store { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }
const KEY = 'hydra_grid:preset:';
const NOW = 'hydra_grid:preset-now';

export class Presets {
  /** the slot last loaded or saved, or -1 */
  now = -1;
  /** a slot's contents changed here */
  onput?: (i: number, before: string | null, after: string | null) => void;
  private slots: (string | null)[];
  private undos: ({ now: number } & ({ patch: string } | { slot: number; before: string | null }))[] = [];

  /** patch: the patch being played, and how to play another (throws if it can't) */
  /** text: the patch as a preset. state: with what isn't in its code yet, for undo */
  constructor(private patch: { text(): string; state(): string; play(text: string): void }, private store?: Store, tidy: (text: string) => string = (t) => t) {
    this.slots = Array.from({ length: SLOTS }, (_, i) => { try { const t = store?.getItem(KEY + i) ?? null; return t === null ? null : tidy(t); } catch { return null; } });
    try { this.point(+(store?.getItem(NOW) ?? -1)); } catch { /* no storage */ }
  }
  get(i: number) { return this.slots[i] ?? null; }
  get canUndo() { return this.undos.length > 0; }
  /** has the patch changed since it was loaded or saved? */
  get changed() { return this.get(this.now) !== this.patch.text(); }

  save(i: number): string {
    const before = this.get(i), now = this.now, text = this.patch.text();
    if (before === text) { this.point(i); return `preset ${i + 1} is already this patch`; }
    if (!this.put(i, text)) return 'not saved: the browser wouldn’t store it';
    this.remember({ slot: i, before, now });
    this.point(i);
    return before === null ? `saved as preset ${i + 1}` : `saved over preset ${i + 1} (undo brings the old one back)`;
  }
  /** done: called once it plays, and not if it can't */
  load(i: number, done: () => void = () => {}): string {
    const text = this.get(i), now = this.now, patch = this.patch.state(), differs = this.changed || this.get(now) !== text;
    if (text === null) return `preset ${i + 1} is empty: hold to save here`;
    try { this.patch.play(text); } catch (e: any) { return `can’t load preset ${i + 1}: ${e.message}`; }
    if (differs) this.remember({ patch, now });
    this.point(i);
    done();
    return `preset ${i + 1}`;
  }
  clear(i: number): string {
    const before = this.get(i), now = this.now;
    if (before === null) return `preset ${i + 1} is already empty`;
    if (!this.put(i, null)) return 'not cleared: the browser wouldn’t allow it';
    this.remember({ slot: i, before, now });
    if (now === i) this.point(-1);
    return `cleared preset ${i + 1} (undo brings it back)`;
  }
  undo(): string {
    const u = this.undos.at(-1);
    if (!u) return 'nothing to undo';
    if ('slot' in u) { if (!this.put(u.slot, u.before)) return 'not undone: the browser wouldn’t store it'; }
    else this.patch.play(u.patch);
    this.undos.pop();
    this.point(u.now);
    return 'slot' in u ? `preset ${u.slot + 1} is as it was` : 'back to the patch from before loading';
  }
  /** another patch was opened some other way */
  forget() { this.point(-1); }

  private remember(u: Presets['undos'][number]) { this.undos.push(u); if (this.undos.length > 50) this.undos.shift(); }
  private put(i: number, text: string | null) {
    try { if (text === null) this.store?.removeItem(KEY + i); else this.store?.setItem(KEY + i, text); } catch { return false; }
    const before = this.slots[i];
    this.slots[i] = text;
    this.onput?.(i, before, text);
    return true;
  }
  /** the folder says what's in a slot */
  adopt(i: number, text: string | null) {
    if (this.get(i) === text) return;
    this.slots[i] = text;
    try { if (text === null) this.store?.removeItem(KEY + i); else this.store?.setItem(KEY + i, text); } catch { /* the folder has it */ }
    if (text === null && this.now === i) this.point(-1);
  }
  point(i: number) {
    this.now = this.get(i) === null ? -1 : i;
    try { this.store?.setItem(NOW, String(this.now)); } catch { /* only a convenience */ }
  }
}
