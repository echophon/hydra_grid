// The grid: pages of the instrument, one key handler for hardware and screen, one frame of LEDs.
import type { Motion } from './motion';
import { modulation } from './pages/modulation';
import { structure } from './pages/structure';
import { H, W } from './pages/types';
import type { Patch } from './patch';

export class Surface {
  readonly pages;
  page = 0;
  private held = new Set<string>();
  constructor(private patch: Patch, motion: Motion) { this.pages = [structure(patch, motion), modulation(patch, motion)]; }
  get current() { return this.pages[this.page]; }

  key(x: number, y: number, down: boolean, now: number) {
    const id = `${x},${y}`;
    if (down === this.held.has(id)) return; // repeats, and key-ups of keys we already let go
    if (down) this.held.add(id); else this.held.delete(id);
    if (down) this.patch.message = '';
    if (x === 15 && y === 7) { if (down) this.go(1 - this.page); return; }
    this.current.key(x, y, down, now);
  }
  go(page: number) { this.current.release(); this.held.clear(); this.page = page; }
  release() { this.current.release(); this.held.clear(); }
  describe(x: number, y: number) {
    return x === 15 && y === 7 ? `to the ${this.pages[1 - this.page].name} page` : this.current.describe(x, y);
  }
  frame(now: number): number[][] {
    this.current.tick?.(now);
    const levels = Array.from({ length: H }, () => Array(W).fill(0));
    this.current.draw((x, y, l) => { if (x < W && y < H) levels[y][x] = Math.max(0, Math.min(15, Math.round(l))); });
    levels[7][15] = this.page ? 12 : 4;
    return levels;
  }
}
