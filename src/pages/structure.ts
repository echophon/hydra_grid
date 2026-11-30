// Page 1: the code's structure. The chain, going inside functions, parameters, edit verbs, palette.
import { PALETTE, SOURCES } from '../config';
import { defs, snippet } from '../defs';
import type { Motion } from '../motion';
import { keyOf, type Patch } from '../patch';
import { clamp, rangeOf, toPos, toVal } from '../ranges';
import { fmt } from '../tree';
import { createFingers, isParam, ROWS, type Nav } from './nav';
import { W, type Page } from './types';

const VERBS = ['bypass', 'duplicate', 'delete', 'move left', 'move right', 'undo', 'more parameters'];
const FIRST_SOURCE = 9; // row 6, x9–14
const KEYS = W - 1; // palette keys in row 7 (x15 changes page)

export function structure(patch: Patch, motion: Motion, nav: Nav): Page {
  // the palette: config.ts first, then what extensions added, in banks of 15 (row 6, x7–8)
  let bank = 0;
  const palette = () => [...PALETTE.slice(0, KEYS), ...Array(Math.max(0, KEYS - PALETTE.length)).fill(''), ...defs.extra.map(snippet)];
  const banks = () => Math.ceil(palette().length / KEYS);
  const bankNow = () => Math.min(bank, banks() - 1);
  const pal = (x: number): string | undefined => (x < KEYS ? palette()[bankNow() * KEYS + x] || undefined : undefined);

  const fingers = createFingers();
  const param = nav.param;

  return {
    name: 'structure',
    hint: 'row 0    chain: tap = select, hold a bright one = go inside\nrow 1    where you are: tap = back out\nrows 2–5 its parameters\nrow 6    bypass · duplicate · delete · ← · → · undo · more\n         x7–8 more functions · x9–14 replace the source\n         x15 presets\nrow 7    insert after the selected function\n         x15 to the modulation page',
    enter() { patch.mod = -1; if (patch.touched.startsWith('mod')) patch.touched = ''; },
    release() { nav.release(); fingers.clear(); },
    key(x, y, down, now) {
      if (y < 2) return nav.key(x, y, down, now);
      if (!down) { if (isParam(y)) fingers.up(x, y); return; }
      const n = patch.node;
      if (isParam(y)) {
        const p = param(y);
        if (!n || !p) return;
        if (!p.knob) { patch.touched = keyOf(n, p); patch.message = `${p.name} is ${p.text ?? 'not a number'}: yours, in code`; return; }
        const at = fingers.down(x, y);
        patch.set(n, p, +toVal(rangeOf(n, p), at / (W - 1)).toPrecision(3));
      } else if (y === 6) {
        if (x === 0) patch.bypass();
        else if (x === 1) patch.duplicate();
        else if (x === 2) patch.remove();
        else if (x === 3) patch.shift(-1);
        else if (x === 4) patch.shift(1);
        else if (x === 5) patch.undo();
        else if (x === 6) nav.toggleMore();
        else if (x === 7) bank = Math.max(0, bankNow() - 1);
        else if (x === 8) bank = Math.min(banks() - 1, bankNow() + 1);
        else if (SOURCES[x - FIRST_SOURCE]) patch.replaceSource(SOURCES[x - FIRST_SOURCE]);
      } else if (y === 7) { const s = pal(x); if (s) (s[0] === '.' ? patch.insert(s) : patch.replaceSource(s)); }
    },
    tick: nav.tick,
    slides: (_x, y) => isParam(y),
    draw(put) {
      const n = patch.node, c = patch.chain;
      if (!n || !c) { put(5, 6, patch.canUndo ? 5 : 1); return; }
      nav.draw(put, (m) => (m.child ? 8 : 4));
      for (let i = 0; i < ROWS; i++) {
        const p = param(2 + i);
        if (!p) continue;
        if (!p.knob) { for (let x = 0; x < W; x += 3) put(x, 2 + i, 1); continue; }
        const r = rangeOf(n, p);
        const at = clamp(toPos(r, patch.base(n, p))) * (W - 1), zero = r[0] < 0 ? clamp(toPos([r[0], r[1]], 0)) * (W - 1) : 0;
        const playing = motion.pos(keyOf(n, p)) * (W - 1);
        const bar = p.written || patch.moved.has(keyOf(n, p)) ? 4 : 2;
        for (let x = 0; x < W; x++)
          put(x, 2 + i, Math.max(x >= Math.min(zero, at) && x <= Math.max(zero, at) ? bar : 0, 14 * (1 - Math.abs(x - at)), 8 * (1 - Math.abs(x - playing))));
      }
      VERBS.forEach((_, x) => put(x, 6, x === 0 && patch.off.has(n.id) ? 13 : x === 5 ? (patch.canUndo ? 5 : 1) : x === 6 ? nav.moreLevel() : 4));
      SOURCES.forEach((s, i) => put(FIRST_SOURCE + i, 6, c.nodes[0].def.name === s.split('(')[0] ? 9 : 2));
      if (banks() > 1) { put(7, 6, bankNow() > 0 ? 6 : 1); put(8, 6, bankNow() < banks() - 1 ? 6 : 1); }
      for (let x = 0; x < KEYS; x++) { const s = pal(x); if (s) put(x, 7, s[0] !== '.' ? 9 : defs.method(s.slice(1).split('(')[0])?.type.startsWith('combine') ? 6 : 3); }
    },
    describe(x, y) {
      const n = patch.node;
      if (y < 2) return nav.describe(x, y);
      if (isParam(y)) { const p = param(y); return n && p ? `${n.name} ${p.name} = ${p.knob ? fmt(patch.base(n, p)) : p.text ?? '?'}` : ''; }
      if (y === 6 && (x === 7 || x === 8)) return banks() > 1 ? `palette ${bankNow() + 1} of ${banks()}` : '';
      if (y === 6) return VERBS[x] ?? (SOURCES[x - FIRST_SOURCE] ? `source: ${SOURCES[x - FIRST_SOURCE]}` : '');
      const s = pal(x);
      return s ? (s[0] === '.' ? `insert ${s}` : `source: ${s}`) : '';
    },
    rows() {
      const n = patch.node;
      const label = (y: number) => { const p = param(y); return n && p ? { name: p.name, text: p.knob ? fmt(patch.base(n, p)) : 'code', selected: patch.touched === keyOf(n, p) } : { name: '', text: '' }; };
      return [{ name: 'chain', text: '', dim: true }, { name: patch.path.length ? 'back out' : '', text: '', dim: true }, label(2), label(3), label(4), label(5), { name: '', text: '' }, { name: 'insert', text: '', dim: true }];
    },
  };
}
