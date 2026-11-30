// The presets page: tap = load (and on to the structure page), hold = save.
import { HOLD_MS } from '../config';
import type { Patch } from '../patch';
import type { Presets } from '../presets';
import { W, type Page } from './types';

export function presetsPage(patch: Patch, presets: Presets, loaded: () => void): Page {
  let press: { slot: number; at: number } | null = null;
  let clearing = false;
  let clock = 0;
  let changed = false, checked = -Infinity;
  const slot = (x: number, y: number) => y * W + x;
  const say = (m: string) => { patch.message = m; checked = -Infinity; };
  /** checked each frame and on release: a slow frame mustn't turn a save into a load */
  const tick = (now: number) => {
    clock = now;
    if (press && now - press.at >= HOLD_MS) { const { slot: s } = press; press = null; say(presets.save(s)); }
    if (now - checked > 250) { checked = now; changed = presets.changed; }
  };
  return {
    name: 'presets',
    hint: 'rows 0–6 tap = load and play it, hold = save here\nrow 7    x0 undo the last load, save or clear\n         hold x1 + tap a preset: clear it\n         x15 back',
    enter() { checked = -Infinity; },
    release() { press = null; clearing = false; },
    key(x, y, down, now) {
      if (y === 7) {
        if (x === 0 && down) say(presets.undo());
        if (x === 1) { clearing = down; if (down) { press = null; say('tap a preset to clear it'); } }
        return;
      }
      const s = slot(x, y);
      if (down) {
        if (clearing) say(presets.clear(s));
        else press = { slot: s, at: now }; // a second finger takes over
        return;
      }
      if (press?.slot !== s) return;
      tick(now);
      if (press) { press = null; say(presets.load(s, loaded)); }
    },
    tick,
    draw(put) {
      for (let y = 0; y < 7; y++) for (let x = 0; x < W; x++) {
        const s = slot(x, y), full = presets.get(s) !== null;
        put(x, y, press?.slot === s ? 10 : s === presets.now ? (changed ? 11 + 4 * Math.sin(clock / 250) : 15) : full ? 5 : clearing ? 0 : 1);
      }
      put(0, 7, presets.canUndo ? 5 : 1);
      put(1, 7, clearing ? 13 : 3);
    },
    describe(x, y) {
      if (y === 7) return x === 0 ? 'undo the last load, save or clear' : x === 1 ? 'hold and tap a preset: clear it' : '';
      const s = slot(x, y), text = presets.get(s);
      if (text === null) return `preset ${s + 1}: empty`;
      const line = text.split('\n').find((l) => l.trim() && !/^\s*(let|const|var|await|\/\/ hydra_grid)\b/.test(l)) ?? '';
      return `preset ${s + 1}${s === presets.now ? (changed ? ' (changed since)' : ' (playing)') : ''}: ${line.trim().slice(0, 60)}`;
    },
    rows: () => [
      { name: presets.now < 0 ? 'presets' : `preset ${presets.now + 1}`, text: presets.now < 0 ? '' : changed ? 'changed' : 'playing', selected: presets.now >= 0 },
      ...Array.from({ length: 6 }, () => ({ name: '', text: '' })), { name: 'undo · clear', text: '', dim: true },
    ],
  };
}
