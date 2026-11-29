// Page 1: the code's structure. The chain, going inside functions, parameters, edit verbs, palette.
import { HOLD_MS, PALETTE, SOURCES } from '../config';
import { defs, snippet } from '../defs';
import type { Motion } from '../motion';
import { keyOf, type Patch } from '../patch';
import { clamp, rangeOf, toPos, toVal } from '../ranges';
import { fmt } from '../tree';
import { W, type Page } from './types';

const VERBS = ['bypass', 'duplicate', 'delete', 'move left', 'move right', 'undo', 'more parameters'];
const KEYS = W - 1; // palette keys in row 7 (x15 changes page)
const ROWS = 4; // parameter faders, rows 2–5

export function structure(patch: Patch, motion: Motion): Page {
  let more = 0;
  let moreOf = '';
  let hold: { x: number; id: string; at: number } | null = null;
  const fingers = new Map<number, number[]>(); // row → held columns

  // the palette: config.ts first, then what extensions added, in banks of 15 (row 6, x8–9)
  let bank = 0;
  const palette = () => [...PALETTE.slice(0, KEYS), ...Array(Math.max(0, KEYS - PALETTE.length)).fill(''), ...defs.extra.map(snippet)];
  const banks = () => Math.ceil(palette().length / KEYS);
  const bankNow = () => Math.min(bank, banks() - 1);
  const pal = (x: number): string | undefined => (x < KEYS ? palette()[bankNow() * KEYS + x] || undefined : undefined);

  const skip = () => (moreOf === patch.sel ? more : 0);
  const param = (y: number) => patch.node?.params[y - 2 + skip()];
  const isParam = (y: number) => y >= 2 && y < 2 + ROWS;
  const first = () => { const c = patch.chain?.nodes ?? []; return Math.max(0, Math.min(c.indexOf(patch.node!) - W / 2, c.length - W)); };
  // each chain key held keeps meaning the same function even if the row scrolls
  const atKey = (x: number) => patch.chain?.nodes[x + first()];
  const root = (x: number) => (x >= 8 && x < 15 && patch.tree.roots.length > 1 ? patch.tree.roots[x - 8] : undefined);

  return {
    name: 'structure',
    hint: 'row 0    chain: tap = select, hold a bright one = go inside\nrow 1    where you are: tap = back out\nrows 2–5 its parameters\nrow 6    bypass · duplicate · delete · ← · → · undo · more\n         x8–9 more functions · x10–15 replace the source\nrow 7    insert after the selected function\n         x15 to the modulation page',
    release() { hold = null; fingers.clear(); },
    key(x, y, down, now) {
      if (!down) {
        if (y === 0 && hold?.x === x) hold = null;
        if (isParam(y)) fingers.set(y, (fingers.get(y) ?? []).filter((c) => c !== x));
        return;
      }
      const n = patch.node;
      if (y === 0) {
        const hit = atKey(x);
        if (hit) { patch.select(hit); hold = { x, id: hit.id, at: now }; }
      } else if (y === 1) {
        patch.select(patch.path[x] ?? root(x)?.nodes[0]);
      } else if (isParam(y)) {
        const p = param(y);
        if (!n || !p) return;
        if (!p.knob) { patch.touched = keyOf(n, p); patch.message = `${p.name} is ${p.text ?? 'not a number'}: yours, in code`; return; }
        const held = fingers.get(y) ?? [];
        const at = held.length ? (x + held.at(-1)!) / 2 : x; // two fingers = halfway between
        fingers.set(y, [...held, x]);
        patch.set(n, p, +toVal(rangeOf(n, p), at / (W - 1)).toPrecision(3));
      } else if (y === 6) {
        if (x === 0) patch.bypass();
        else if (x === 1) patch.duplicate();
        else if (x === 2) patch.remove();
        else if (x === 3) patch.shift(-1);
        else if (x === 4) patch.shift(1);
        else if (x === 5) patch.undo();
        else if (x === 6 && n) { more = n.params.length > ROWS && !skip() ? ROWS : 0; moreOf = n.id; }
        else if (x === 8) bank = Math.max(0, bankNow() - 1);
        else if (x === 9) bank = Math.min(banks() - 1, bankNow() + 1);
        else if (SOURCES[x - 10]) patch.replaceSource(SOURCES[x - 10]);
      } else if (y === 7) { const s = pal(x); if (s) (s[0] === '.' ? patch.insert(s) : patch.replaceSource(s)); }
    },
    tick(now) {
      if (!hold || now - hold.at < HOLD_MS) return;
      const n = patch.byId(hold.id);
      hold = null;
      if (n?.child) { patch.select(n.child.nodes[0]); patch.message = `inside ${n.name}`; }
    },
    slides: (_x, y) => isParam(y),
    draw(put) {
      const n = patch.node, c = patch.chain;
      if (!n || !c) { put(5, 6, patch.canUndo ? 5 : 1); return; }
      c.nodes.slice(first(), first() + W).forEach((m, x) => put(x, 0, m === n ? 15 : patch.off.has(m.id) ? 1 : m.child ? 8 : 4));
      patch.path.forEach((_, x) => put(x, 1, 8));
      const top = patch.path[0]?.chain ?? c;
      for (let x = 8; x < 15; x++) { const r = root(x); if (r) put(x, 1, r === top ? 10 : 3); }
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
      VERBS.forEach((_, x) => put(x, 6, x === 0 && patch.off.has(n.id) ? 13 : x === 5 ? (patch.canUndo ? 5 : 1) : x === 6 ? (n.params.length > ROWS ? (skip() ? 12 : 5) : 0) : 4));
      SOURCES.forEach((s, i) => put(10 + i, 6, c.nodes[0].def.name === s.split('(')[0] ? 9 : 2));
      if (banks() > 1) { put(8, 6, bankNow() > 0 ? 6 : 1); put(9, 6, bankNow() < banks() - 1 ? 6 : 1); }
      for (let x = 0; x < KEYS; x++) { const s = pal(x); if (s) put(x, 7, s[0] !== '.' ? 9 : defs.method(s.slice(1).split('(')[0])?.type.startsWith('combine') ? 6 : 3); }
    },
    describe(x, y) {
      const n = patch.node;
      if (y === 0) { const m = atKey(x); return m ? patch.text.slice(m.at, m.end).replace(/\s+/g, ' ').slice(0, 60) + (m.child ? '   hold: go inside' : '') : ''; }
      if (y === 1) { const m = patch.path[x]; return m ? `back out to ${m.name}` : root(x) ? `chain ${x - 7}` : ''; }
      if (isParam(y)) { const p = param(y); return n && p ? `${n.name} ${p.name} = ${p.knob ? fmt(patch.base(n, p)) : p.text ?? '?'}` : ''; }
      if (y === 6 && (x === 8 || x === 9)) return banks() > 1 ? `palette ${bankNow() + 1} of ${banks()}` : '';
      if (y === 6) return VERBS[x] ?? (SOURCES[x - 10] ? `source: ${SOURCES[x - 10]}` : '');
      const s = pal(x);
      return s ? (s[0] === '.' ? `insert ${s}` : `source: ${s}`) : '';
    },
  };
}
