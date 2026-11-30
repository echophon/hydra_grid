// Page 2: the structure page seen through a modulator. Same function, same parameters, same rows — the
// faders set how deeply the chosen modulator moves each one. Holding a modulator goes inside it: its own
// settings, and what moves them.
import { HOLD_MS, MAX_DEPTH, RATE } from '../config';
import type { Motion } from '../motion';
import { keyOf, type Patch } from '../patch';
import { clamp, rangeOf, toPos, toVal } from '../ranges';
import { fmt, type Node } from '../tree';
import { createFingers, isParam, ROWS, type Nav } from './nav';
import { W, type Page } from './types';

const pct = (v: number) => `${Math.round(v * 100)}%`;
const TOP = W - 1;
/** depth is finer near zero; x0 is off */
const depthAt = (x: number) => MAX_DEPTH * (x / TOP) ** 2;
const xAt = (depth: number) => TOP * Math.sqrt(Math.min(1, Math.abs(depth) / MAX_DEPTH)); // a negative depth is written in code: same, upside down

const HINT = 'row 0    chain: tap = select, hold a bright one = go inside\nrow 1    where you are: tap = back out\nrows 2–5 how much the modulator moves each parameter (x0 = off)\nrow 6    mute · spread · disconnect · − speed + · undo · more · x15 presets\nrow 7    modulators: tap = choose, hold = go inside it\n         hold one + tap row 0: spread it over that function\n         x14 overview · x15 to the structure page';

export function modulation(patch: Patch, motion: Motion, nav: Nav): Page {
  let chosen = 0;
  let inside = -1; // the modulator we've gone into
  let press: { m: number; at: number; before: number; used: boolean; told: boolean } | null = null;
  const fingers = createFingers();

  const spreadable = (n: Node) => { const k = n.params.filter((p) => p.knob), w = k.filter((p) => p.written); return w.length ? w : k; };
  const within = (n: Node): Node[] => [n, ...(n.child?.nodes.flatMap(within) ?? [])];
  /** a modulator's line may have been deleted or moved */
  const valid = () => { if (patch.mod >= 0) chosen = patch.mod; if (!patch.mods[chosen]) choose(0); else if (patch.mod < 0) patch.mod = chosen; if (inside >= patch.mods.length) inside = -1; };
  const choose = (m: number) => { chosen = m; patch.mod = m; };
  const enter = (m: number) => { inside = m; if (patch.touched.startsWith('mod')) patch.touched = ''; };
  const movedBy = (key: string) => patch.mods.flatMap((m, i) => (i !== chosen && patch.depth(i, key) ? [m.name] : []));
  const away = (n: Node) => Math.max(0, ...n.params.map((p) => (p.knob && patch.routed(keyOf(n, p)) ? Math.abs(motion.pos(keyOf(n, p)) - clamp(toPos(rangeOf(n, p), patch.base(n, p)))) : 0)));
  const isMoved = (n: Node) => n.params.some((p) => patch.routed(keyOf(n, p)));

  /** what each of rows 2–5 is about */
  interface Row { name: string; key: string; kind: 'depth' | 'value' | 'code'; text: string; x: number; set(x: number): void; pos: number }
  const depthRow = (name: string, key: string, pos: number, now: number): Row => {
    const d = patch.depth(chosen, key);
    return {
      name, key, kind: 'depth', text: d ? pct(d) : 'off', x: xAt(d), pos,
      set: (x) => { patch.checkpoint(`${chosen}>${key}`, now); patch.setDepth(chosen, key, (patch.depth(chosen, key) < 0 ? -1 : 1) * depthAt(x)); patch.touched = key; },
    };
  };
  function row(y: number, now = 0): Row | undefined {
    if (inside >= 0) {
      const m = inside, what = y % 2 ? 'depth' : 'speed';
      if (y >= 4) return depthRow(`${what} ← ${patch.mods[chosen].name}`, `mod${m}:${what}`, 0, now);
      const speed = what === 'speed', written = patch.mods[m].def?.[what];
      if (written && !written.knob) return { name: what, key: `mod${m}:${what}`, kind: 'code', text: written.text ?? '?', x: 0, pos: 0, set: () => { patch.touched = `mod${m}:${what}`; patch.message = `${what} is ${written.text}: yours, in code`; } };
      return {
        name: what, key: `mod${m}:${what}`, kind: 'value', pos: 0, text: speed ? `${fmt(patch.rates[m])}/s` : pct(patch.amounts[m]),
        x: TOP * (speed ? clamp(toPos(RATE, patch.rates[m])) : patch.amounts[m]),
        set: (x) => { patch.touched = `mod${m}:${what}`; if (speed) patch.rates[m] = +toVal(RATE, x / TOP).toPrecision(3); else patch.amounts[m] = x / TOP; },
      };
    }
    const n = patch.node, p = nav.param(y);
    if (!n || !p) return;
    const key = keyOf(n, p);
    if (!p.knob) return { name: p.name, key, kind: 'code', text: p.text ?? '?', x: 0, pos: 0, set: () => { patch.touched = key; patch.message = `${p.name} is ${p.text ?? 'not a number'}: yours, in code`; } };
    return depthRow(p.name, key, motion.pos(key) * TOP, now);
  }
  function rowText(y: number) {
    const r = row(y);
    if (!r) return '';
    if (r.kind === 'code') return `${inside >= 0 ? patch.mods[inside].name : patch.node!.name} ${r.name} = ${r.text}`;
    if (inside >= 0) return r.kind === 'value' ? `${patch.mods[inside].name} ${r.name}: ${r.text}` : `${patch.mods[chosen].name} → ${patch.mods[inside].name}’s ${y % 2 ? 'depth' : 'speed'}: ${r.text}`;
    const others = movedBy(r.key);
    return `${patch.mods[chosen].name} → ${patch.node!.name} ${r.name}: ${r.text}${others.length ? `   also moved by ${others.join(', ')}` : ''}${patch.muted.has(patch.sel) ? '   (muted)' : ''}`;
  }
  const modText = (m: number) => { const n = patch.targets(m).length; return `${patch.mods[m].name}: ${fmt(patch.rates[m])} cycles/s, moves ${n || 'no'} number${n === 1 ? '' : 's'}`; };
  const faster = (f: number) => { const m = inside >= 0 ? inside : chosen; patch.rates[m] = +clamp(patch.rates[m] * f, RATE[0], RATE[1]).toPrecision(3); patch.message = modText(m); };
  function spread(nodes: Node[], what: string) {
    const keys = nodes.flatMap((n) => spreadable(n).map((p) => keyOf(n, p))).filter((k) => !patch.depth(chosen, k));
    if (keys.length) { patch.checkpoint(); for (const k of keys) patch.toggleRoute(chosen, k); }
    patch.message = keys.length ? `${patch.mods[chosen].name} → ${keys.length} number${keys.length === 1 ? '' : 's'} of ${what}` : `${patch.mods[chosen].name} already moves everything in ${what}`;
  }
  const verbs: (() => void)[] = [
    () => { const n = patch.node; if (inside < 0 && n) { patch.checkpoint(); if (!patch.muted.delete(n.id)) patch.muted.add(n.id); patch.message = `${n.name}: modulation ${patch.muted.has(n.id) ? 'muted' : 'on'}`; } },
    () => { const n = patch.node; if (inside < 0 && n) spread([n], n.name); },
    () => {
      if (inside >= 0) { patch.checkpoint(); for (const w of ['speed', 'depth']) patch.disconnect(-1, `mod${inside}:${w}`, false); patch.message = `nothing moves ${patch.mods[inside].name} now`; return; }
      const n = patch.node;
      if (!n || !isMoved(n)) { patch.message = 'nothing to disconnect'; return; }
      patch.checkpoint();
      for (const p of n.params) patch.disconnect(-1, keyOf(n, p), false);
      patch.message = `${n.name} disconnected`;
    },
    () => faster(1 / 1.5),
    () => faster(1.5),
    () => patch.undo(),
    () => { if (inside < 0) nav.toggleMore(); },
  ];
  const VERBS = () => (inside >= 0 ? ['', '', `disconnect everything that moves ${patch.mods[inside].name}`, `${patch.mods[inside].name} slower`, `${patch.mods[inside].name} faster`, 'undo', '']
    : ['mute this function’s modulation', `spread ${patch.mods[chosen].name} over this function`, 'disconnect this function', `${patch.mods[chosen].name} slower`, `${patch.mods[chosen].name} faster`, 'undo', 'more parameters']);

  return {
    name: 'modulation',
    get hint() {
      return inside < 0 ? HINT : `inside ${patch.mods[inside].name}\nrow 0    the modulators: tap = inside that one\nrow 1    tap = back out to the code\nrows 2–3 its speed and depth\nrows 4–5 how much the modulator in row 7 moves those (x0 = off)\nrow 6    x2 disconnect · x3–4 slower, faster · x5 undo\nrow 7    which modulator moves it`;
    },
    enter() { if (patch.mod >= 0) chosen = patch.mod; patch.mod = chosen; inside = -1; if (patch.touched.startsWith('mod')) patch.touched = ''; },
    release() { nav.release(); fingers.clear(); press = null; },
    cursor() { inside = -1; if (patch.mod >= 0) choose(patch.mod); else patch.mod = chosen; },
    key(x, y, down, now) {
      valid();
      if (!down) {
        if (isParam(y)) fingers.up(x, y);
        if (y < 2) nav.key(x, y, false, now);
        if (y === 7 && press?.m === x) {
          const p = press;
          press = null;
          if (!p.used && now - p.at >= HOLD_MS) { choose(p.before); enter(x); patch.message = `inside ${patch.mods[x].name}`; }
        }
        return;
      }
      if (press && y === 0) { // modulator held: give it to the function tapped
        press.used = true;
        if (inside >= 0) return;
        const n = nav.at(x);
        if (n) spread(within(n), n.child ? `${n.name} and what’s inside` : n.name);
        return;
      }
      if (inside >= 0 && y === 0) { if (patch.mods[x]) { enter(x); patch.message = `inside ${patch.mods[x].name}`; } }
      else if (inside >= 0 && y === 1) { if (x === 0) { inside = -1; patch.message = `back to ${patch.node?.name ?? 'the code'}`; } }
      else if (y < 2) nav.key(x, y, true, now);
      else if (isParam(y)) { if (press) press.used = true; row(y, now)?.set(fingers.down(x, y)); patch.message ||= rowText(y); }
      else if (y === 6) verbs[x]?.();
      else if (patch.mods[x]) {
        if (!press) press = { m: x, at: now, before: chosen, used: false, told: false };
        choose(x);
        patch.message = modText(x);
      }
    },
    tick(now) {
      valid();
      nav.tick(now);
      if (press && !press.used && !press.told && now - press.at >= HOLD_MS) { press.told = true; patch.message = inside >= 0 ? `let go: inside ${patch.mods[press.m].name}` : `let go: inside ${patch.mods[press.m].name}. Tap row 0: spread it`; }
    },
    slides: (_x, y) => isParam(y),
    draw(put) {
      if (inside >= 0) {
        patch.mods.forEach((_, m) => put(m, 0, m === inside ? 15 : 4 + 3 * clamp(motion.signal[m] ?? 0, -1, 1)));
        put(0, 1, 8);
      } else nav.draw(put, (n) => {
        const all = within(n), on = all.some(isMoved);
        return (n.child ? 7 : 3) + (on ? 2 + 12 * Math.min(0.4, Math.max(...all.map(away))) : 0);
      });
      const muted = inside < 0 && patch.muted.has(patch.sel);
      for (let y = 2; y < 2 + ROWS; y++) {
        const r = row(y);
        if (!r) continue;
        if (r.kind === 'code') { for (let x = 0; x < W; x += 3) put(x, y, 1); continue; }
        const off = r.kind === 'depth' && r.x === 0;
        const floor = r.kind === 'depth' && movedBy(r.key).length ? 2 : 0; // another modulator is at work here
        for (let x = 0; x < W; x++)
          put(x, y, Math.max(floor, x <= r.x && !off ? (muted ? 2 : 4) : 0, off ? (x === 0 ? 4 : 0) : (muted ? 6 : 14) * (1 - Math.abs(x - r.x)), r.kind === 'depth' && patch.routed(r.key) ? 7 * (1 - Math.abs(x - r.pos)) : 0));
      }
      const canDo = VERBS();
      verbs.forEach((_, x) => put(x, 6, !canDo[x] ? 0 : x === 0 ? (muted ? 13 : 4) : x === 5 ? (patch.canUndo ? 5 : 1) : x === 6 ? nav.moreLevel() : 4));
      patch.mods.forEach((_, m) => {
        const here = inside >= 0 ? ['speed', 'depth'].some((w) => patch.depth(m, `mod${inside}:${w}`)) : !!patch.node?.params.some((p) => patch.depth(m, keyOf(patch.node!, p)));
        put(m, 7, (m === chosen ? 12 : here ? 7 : 3) + (m === chosen ? 3 : 2) * clamp(motion.signal[m] ?? 0, -1, 1));
      });
      put(14, 7, 5);
    },
    describe(x, y) {
      if (inside >= 0 && y === 0) return patch.mods[x] ? `inside ${patch.mods[x].name}` : '';
      if (inside >= 0 && y === 1) return x ? '' : `back out to ${patch.node?.name ?? 'the code'}`;
      if (y < 2) return nav.describe(x, y);
      if (isParam(y)) return rowText(y);
      if (y === 6) return VERBS()[x] ?? '';
      return patch.mods[x] ? `${modText(x)}   hold: go inside` : x === 14 ? 'overview: every number at once' : '';
    },
    rows() {
      const label = (y: number) => { const r = row(y); return r ? { name: r.name, text: r.text, signal: r.key && r.kind === 'depth' && inside < 0 && patch.routed(r.key) ? motion.pos(r.key) * 2 - 1 : undefined, selected: !!r.key && r.key === patch.touched } : { name: '', text: '' }; };
      return [
        { name: inside >= 0 ? 'modulators' : 'chain', text: '', dim: true }, { name: inside >= 0 || patch.path.length ? 'back out' : '', text: '', dim: true },
        label(2), label(3), label(4), label(5), { name: '', text: '' },
        { name: patch.mods[chosen].name, text: `moves ${patch.targets(chosen).length}`, signal: motion.signal[chosen], selected: true },
      ];
    },
  };
}
