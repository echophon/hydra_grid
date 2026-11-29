// Page 2: modulators (rows) × every number in the patch (columns). The last bank is the modulators' own
// speed and depth.
import { SPEEDS } from '../config';
import { MODS } from '../mods';
import type { Motion } from '../motion';
import type { Patch } from '../patch';
import { clamp } from '../ranges';
import { fmt, type Node, type Param } from '../tree';
import { W, type Page } from './types';

interface Col { key: string; label?: string; n?: Node; p?: Param }
const OWN: Col[] = ['speed', 'depth'].flatMap((what) => MODS.map((m, i) => ({ key: `mod${i}:${what}`, label: `${m.name} ${what}` })));
const LEVELS = ['off', 'light', 'medium', 'deep'];
const SLOTS = 5; // patch banks visible at once (x0–4); x5 is the modulators' own bank

export function modulation(patch: Patch, motion: Motion): Page {
  let bank = 0;
  let own = false;
  let focus = 0;

  const count = () => Math.max(1, Math.ceil(patch.columns().length / W));
  const current = () => Math.min(bank, count() - 1);
  const from = () => Math.max(0, Math.min(current() - 2, count() - SLOTS));
  const cols = (): Col[] => (own ? OWN : patch.columns().slice(current() * W, current() * W + W));
  const title = (c: Col) => {
    if (!c.n || !c.p) return c.label ?? '';
    const same = patch.tree.nodes.filter((m) => m.name === c.n!.name);
    return `${c.n.name}${same.length > 1 ? ` #${same.indexOf(c.n) + 1}` : ''} ${c.p.name} (${fmt(patch.base(c.n, c.p))})`;
  };

  return {
    name: 'modulation',
    hint: `rows 0–5 ${MODS.map((m) => m.name).join(' · ')}\n         columns are the numbers in your code\n         press a crossing: light → medium → deep → off\nrow 6    what each number is getting: hold = push to maximum\nrow 7    x0–4 bank · x5 the modulators themselves\n         x6–11 pick a modulator · x12–13 slower / faster\n         x14 clear routes · x15 to the structure page`,
    release() { motion.push.clear(); },
    key(x, y, down) {
      if (!down) { if (y === 6) motion.push.delete(String(x)); return; }
      const c = y < 7 ? cols()[x] : undefined;
      if (c?.n) { patch.select(c.n); patch.touched = c.key; }
      if (y < 6) {
        if (!c) return;
        const k = `${y}>${c.key}`, d = ((patch.routes.get(k) ?? 0) + 1) % 4;
        if (d) patch.routes.set(k, d); else patch.routes.delete(k);
      } else if (y === 6) { if (c?.n) motion.push.set(String(x), c.key); }
      else if (x < SLOTS) { if (from() + x < count()) { bank = from() + x; own = false; } }
      else if (x === SLOTS) own = true;
      else if (x < 12) focus = x - 6;
      else if (x === 12) patch.modSpeed[focus] = Math.max(0, patch.modSpeed[focus] - 1);
      else if (x === 13) patch.modSpeed[focus] = Math.min(SPEEDS.length - 1, patch.modSpeed[focus] + 1);
      else if (x === 14) patch.clearRoutes();
    },
    draw(put) {
      let stripe = 0;
      let last: Node | undefined;
      cols().forEach((c, x) => {
        if (c.n !== last) { stripe = 1 - stripe; last = c.n; } // neighbouring functions alternate in brightness
        MODS.forEach((_, m) => { const d = patch.routes.get(`${m}>${c.key}`) ?? 0; put(x, m, d ? 3 * d + 2 * d * motion.signal[m] : m === focus ? 1 : 0); });
        put(x, 6, c.n ? 1 + stripe * 2 + motion.pos(c.key) * 11 : 3);
      });
      for (let x = 0; x < SLOTS; x++) put(x, 7, from() + x < count() ? (!own && from() + x === current() ? 12 : 3) : 0);
      put(SLOTS, 7, own ? 12 : 5);
      MODS.forEach((_, m) => put(6 + m, 7, (m === focus ? 8 : 4) + 4 * clamp(motion.signal[m], -1, 1)));
      put(12, 7, patch.modSpeed[focus] > 0 ? 5 : 1);
      put(13, 7, patch.modSpeed[focus] < SPEEDS.length - 1 ? 5 : 1);
      put(14, 7, patch.routes.size ? 5 : 1);
    },
    describe(x, y) {
      const c = cols()[x];
      if (y < 6) return c ? `${MODS[y].name} → ${title(c)}: ${LEVELS[patch.routes.get(`${y}>${c.key}`) ?? 0]}` : '';
      if (y === 6) return c ? title(c) : '';
      if (x < SLOTS) return from() + x < count() ? `bank ${from() + x + 1} of ${count()}` : '';
      if (x === SLOTS) return 'bank: the modulators themselves';
      if (x < 12) return `${MODS[x - 6].name} (${SPEEDS[patch.modSpeed[x - 6]]} cycles/s)`;
      return x === 14 ? 'clear all routes' : x < 14 ? `${MODS[focus].name}: ${SPEEDS[patch.modSpeed[focus]]} cycles/s` : '';
    },
  };
}
