// The overview: every modulator × every number at once. Select a modulator, a number, or a crossing (a modulator on a number); the
// bottom row is a fader for whatever is selected. Pressing selects; only a short tap connects.
import { HOLD_MS, MAX_DEPTH, RATE } from '../config';
import { MODS } from '../mods';
import type { Motion } from '../motion';
import type { Patch } from '../patch';
import { clamp, rangeOf, toPos, toVal } from '../ranges';
import { fmt } from '../tree';
import { W, type Page } from './types';

const COLS = W - 1; // x1–15; x0 is the modulators
const F0 = 2, FN = 11; // the fader: row 7, x2–12
const NUMBERS = 6, BOTTOM = 7; // rows

interface Fader { label: string; text: string; pos: number; set(pos: number): void }
/** depth is finer near zero */
const depthAt = (pos: number) => Math.max(0.01, MAX_DEPTH * pos * pos);
const pct = (v: number) => `${Math.round(v * 100)}%`;

export function overview(patch: Patch, motion: Motion): Page {
  let bank = 0;
  let what: 'speed' | 'depth' = 'speed'; // which of a modulator's two settings the fader (and modulating it) is about
  let followed = '';
  const heldMods: number[] = [];
  /** crossings being pressed: tap connects on release, hold doesn't */
  const pending = new Map<string, { mod: number; key: string; at: number }>();
  const heldNumbers = new Map<number, { key: string; at: number }>();
  let fingers: number[] = [];
  let clearAt: number | null = null;

  const all = () => patch.columns();
  const banks = () => Math.max(1, Math.ceil(all().length / COLS));
  const bankNow = () => Math.min(bank, banks() - 1);
  const cols = () => all().slice(bankNow() * COLS, (bankNow() + 1) * COLS);
  const isMod = (key: string) => /^mod\d/.test(key);
  const name = (key: string) => {
    if (isMod(key)) { const [m, w] = key.slice(3).split(':'); return `${MODS[+m].name}’s ${w}`; }
    const f = patch.find(key);
    if (!f) return '';
    const same = patch.tree.nodes.filter((m) => m.name === f.n.name);
    return `${f.n.name}${same.length > 1 ? ` #${same.indexOf(f.n) + 1}` : ''} ${f.p.name}`;
  };
  const movers = (key: string) => MODS.flatMap((m, i) => (patch.depth(i, key) ? [m.name] : []));
  const routeText = (m: number, key: string) => `${MODS[m].name} → ${name(key)}: ${patch.depth(m, key) ? pct(patch.depth(m, key)) : 'not connected'}`;

  function fader(): Fader | undefined {
    const m = patch.mod, key = patch.touched;
    if (m >= 0 && key) {
      const d = patch.depth(m, key);
      return { label: `${MODS[m].name} → ${name(key)}, depth`, text: d ? pct(d) : 'not connected', pos: Math.sqrt(d / MAX_DEPTH), set: (p) => patch.route(m, key, depthAt(p)) };
    }
    if (m >= 0 && what === 'speed')
      return { label: `${MODS[m].name} speed`, text: `${fmt(patch.rates[m])} cycles/s`, pos: clamp(toPos(RATE, patch.rates[m])), set: (p) => { patch.rates[m] = +toVal(RATE, p).toPrecision(3); } };
    if (m >= 0)
      return { label: `${MODS[m].name} overall depth`, text: pct(patch.amounts[m]), pos: patch.amounts[m], set: (p) => { patch.amounts[m] = p; } };
    const f = patch.find(key);
    if (!f?.p.knob) return;
    const r = rangeOf(f.n, f.p), v = patch.base(f.n, f.p);
    return { label: `${name(key)} value`, text: fmt(v), pos: clamp(toPos(r, v)), set: (p) => patch.set(f.n, f.p, +toVal(r, p).toPrecision(3)) };
  }
  function status(): string {
    const f = fader();
    if (!f) return 'nothing selected';
    let s = `${f.label}: ${f.text}`;
    if (patch.mod < 0) { const m = movers(patch.touched); s += m.length ? `   moved by ${m.join(', ')}` : '   not modulated'; }
    else if (!patch.touched) { const n = patch.targets(patch.mod).length; s += `   moves ${n || 'no'} number${n === 1 ? '' : 's'}`; }
    return s;
  }
  const say = () => { patch.message = status(); };

  return {
    name: 'overview',
    hint: 'x0       select a modulator\n         (hold one, tap another: modulate that one)\nrows 0–5 tap = connect / disconnect, hold = select for depth\nrow 6    tap = select a number, hold = push to its maximum\nrow 7    x0–1 bank · x2–12 fader for what’s selected\n         x13 modulator: speed or depth\n         x14 disconnect what’s selected (hold = everything)\n         x15 back to the modulation page',
    cursor() { patch.mod = -1; },
    release() { heldMods.length = 0; pending.clear(); heldNumbers.clear(); fingers = []; clearAt = null; motion.push.clear(); },
    key(x, y, down, now) {
      const id = `${x},${y}`;
      if (!down) {
        const p = pending.get(id);
        pending.delete(id);
        if (p) { // let go before it became a hold
          if (now - p.at < HOLD_MS && (!isMod(p.key) ? !!patch.find(p.key) : true)) { patch.selectRoute(p.mod, p.key); patch.toggleRoute(p.mod, p.key); say(); }
          return;
        }
        if (x === 0 && y < NUMBERS) { const i = heldMods.indexOf(y); if (i >= 0) heldMods.splice(i, 1); }
        if (y === NUMBERS) { heldNumbers.delete(x); motion.push.delete(String(x)); }
        if (y === BOTTOM) {
          fingers = fingers.filter((f) => f !== x);
          if (x === 14 && clearAt !== null) {
            if (now - clearAt >= HOLD_MS) this.tick!(now); // held, but no frame was drawn since
            else { clearAt = null; patch.disconnect(patch.mod, patch.touched); say(); }
          }
        }
        return;
      }
      if (y < NUMBERS && x === 0) {
        if (heldMods.length) { // the held modulator modulates this one
          const key = `mod${y}:${what}`;
          patch.selectRoute(heldMods[0], key);
          pending.set(id, { mod: heldMods[0], key, at: now });
        } else { heldMods.push(y); patch.selectMod(y); }
        say();
      } else if (y < NUMBERS) {
        const c = cols()[x - 1];
        if (!c) return;
        patch.selectRoute(y, c.key);
        pending.set(id, { mod: y, key: c.key, at: now });
        say();
      } else if (y === NUMBERS) {
        const c = cols()[x - 1];
        if (!c) return;
        patch.selectNumber(c.key);
        heldNumbers.set(x, { key: c.key, at: now });
        say();
      } else if (x < F0) { bank = clamp(bankNow() + (x ? 1 : -1), 0, banks() - 1); patch.message = `bank ${bank + 1} of ${banks()}`; }
      else if (x < F0 + FN) {
        pending.clear(); // a crossing held while using the fader isn't a tap
        const at = fingers.length ? (x + fingers.at(-1)!) / 2 : x; // two fingers = halfway
        fingers.push(x);
        fader()?.set((at - F0) / (FN - 1));
        say();
      } else if (x === 13) {
        what = what === 'speed' ? 'depth' : 'speed';
        if (patch.mod >= 0) { patch.selectMod(patch.mod); say(); } else patch.message = `modulators: ${what}`;
      } else if (x === 14) clearAt = now;
    },
    tick(now) {
      for (const [id, p] of pending) if (now - p.at >= HOLD_MS) { pending.delete(id); say(); }
      for (const [x, h] of heldNumbers) if (now - h.at >= HOLD_MS && !motion.push.has(String(x))) { motion.push.set(String(x), h.key); patch.message = `${name(h.key)}: pushed to its maximum`; }
      if (clearAt !== null && now - clearAt >= HOLD_MS) { clearAt = null; patch.clearRoutes(); patch.message = 'everything disconnected'; }
      if (patch.touched !== followed) { // a number selected elsewhere (the code, the other page): show its bank
        followed = patch.touched;
        const i = all().findIndex((c) => c.key === followed);
        if (i >= 0 && !heldNumbers.size && !pending.size) bank = Math.floor(i / COLS);
      }
    },
    slides: (x, y) => y === BOTTOM && x >= F0 && x < F0 + FN,
    draw(put) {
      const held = heldMods[0];
      MODS.forEach((_, m) => {
        const sel = patch.mod === m;
        const target = held !== undefined && held !== m && patch.depth(held, `mod${m}:${what}`) > 0;
        put(0, m, (sel ? 12 : target ? 8 : 3) + (sel || target ? 3 : 2) * clamp(motion.signal[m], -1, 1));
      });
      let stripe = 0;
      let last = '';
      cols().forEach((c, i) => {
        const x = i + 1, number = patch.touched === c.key;
        if (c.n.id !== last) { stripe = 1 - stripe; last = c.n.id; } // neighbouring functions alternate in brightness
        MODS.forEach((_, m) => {
          const d = patch.depth(m, c.key), here = number && patch.mod === m;
          // brightness is depth only: the movement shows in x0 and row 6
          put(x, m, here ? (d ? 15 : 6) : d ? 6 + 7 * Math.sqrt(d / MAX_DEPTH) : number || patch.mod === m ? 2 : 0);
        });
        const f = rangeOf(c.n, c.p), away = Math.abs(motion.pos(c.key) - clamp(toPos(f, patch.base(c.n, c.p))));
        put(x, NUMBERS, number ? 15 : 2 + stripe * 2 + 9 * Math.min(1, away * 3));
      });
      put(0, BOTTOM, bankNow() > 0 ? 6 : 1);
      put(1, BOTTOM, bankNow() < banks() - 1 ? 6 : 1);
      const f = fader();
      if (f) for (let i = 0; i < FN; i++) { const at = f.pos * (FN - 1); put(F0 + i, BOTTOM, Math.max(1, i <= at ? 4 : 0, 14 * (1 - Math.abs(i - at)))); }
      put(13, BOTTOM, what === 'depth' ? 10 : 3);
      put(14, BOTTOM, patch.routes.size ? 5 : 1);
    },
    describe(x, y) {
      const c = cols()[x - 1];
      if (y < NUMBERS && !x) return `${MODS[y].name}: ${fmt(patch.rates[y])} cycles/s, moves ${patch.targets(y).map(name).join(', ') || 'nothing'}`;
      if (y < NUMBERS) return c ? routeText(y, c.key) : '';
      if (y === NUMBERS) return c ? `${name(c.key)} = ${fmt(patch.base(c.n, c.p))}${movers(c.key).length ? `, moved by ${movers(c.key).join(', ')}` : ''}` : '';
      if (x < F0) return `bank ${bankNow() + 1} of ${banks()}`;
      if (x < F0 + FN) return status();
      return x === 13 ? `modulators: ${what}` : x === 14 ? 'disconnect what’s selected (hold: everything)' : '';
    },
    status,
    rows: () => MODS.map((m, i) => ({ name: m.name, signal: motion.signal[i], text: `moves ${patch.targets(i).length}`, selected: patch.mod === i })),
  };
}
