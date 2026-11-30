// The grid: pages of the instrument, one key handler for hardware and screen, one frame of LEDs.
import type { Motion } from './motion';
import { modulation } from './pages/modulation';
import { createNav } from './pages/nav';
import { overview } from './pages/overview';
import { presetsPage } from './pages/presets';
import { structure } from './pages/structure';
import { H, W, type Page } from './pages/types';
import type { Patch } from './patch';
import { Presets } from './presets';

export class Surface {
  readonly pages: Page[];
  page = 0;
  private from = 0; // where the presets page was opened from
  private held = new Set<string>();
  constructor(private patch: Patch, motion: Motion, presets = new Presets({ text: () => patch.baked(), state: () => patch.save(), play: (t) => { patch.load(t); motion.reset(); } })) {
    const nav = createNav(patch); // shared: both pages are always at the same place in the code
    this.pages = [structure(patch, motion, nav), modulation(patch, motion, nav), overview(patch, motion), presetsPage(patch, presets, () => this.go(0))];
  }
  get current() { return this.pages[this.page]; }

  key(x: number, y: number, down: boolean, now: number) {
    const id = `${x},${y}`;
    if (down === this.held.has(id)) return; // repeats, and key-ups of keys we already let go
    if (down) this.held.add(id); else this.held.delete(id);
    this.patch.message = '';
    if (x === 15 && y === 7) { if (down) this.go(this.next); return; }
    if (this.page === 1 && x === 14 && y === 7) { if (down) this.go(2); return; }
    if (this.opens(x, y)) { if (down) { this.from = this.page; this.go(3); } return; }
    this.current.key(x, y, down, now);
  }
  go(page: number) { this.current.release(); this.held.clear(); this.page = page; this.current.enter?.(); }
  /** where x15 goes: structure ⇄ modulation, and overview → modulation */
  private get next() { return this.page === 3 ? this.from : this.page === 1 ? 0 : 1; }
  /** row 6, x15 of the structure and modulation pages: the presets */
  private opens(x: number, y: number) { return this.page < 2 && x === 15 && y === 6; }
  /** a place in the code was clicked */
  cursor(pos: number) { this.patch.selectAt(pos); this.current.cursor?.(); }
  release() { this.current.release(); this.held.clear(); }
  describe(x: number, y: number) {
    return x === 15 && y === 7 ? `to the ${this.pages[this.next].name} page` : this.opens(x, y) ? 'presets' : this.current.describe(x, y);
  }
  frame(now: number): number[][] {
    this.current.tick?.(now);
    const levels = Array.from({ length: H }, () => Array(W).fill(0));
    this.current.draw((x, y, l) => { if (x < W && y < H) levels[y][x] = Math.max(0, Math.min(15, Math.round(l))); });
    if (this.page < 2) levels[6][15] = 6;
    levels[7][15] = this.page ? 12 : 4;
    return levels;
  }
}
