// Rows 0–1, shared by the structure and modulation pages: the chain, going inside functions, coming back
// out. And which of the selected function's parameters are on rows 2–5. One object for both pages, so
// changing page always lands on the same function and the same parameters.
import { HOLD_MS } from '../config';
import type { Patch } from '../patch';
import type { Node } from '../tree';
import { W, type Put } from './types';

export const ROWS = 4; // parameter rows, 2–5
export const isParam = (y: number) => y >= 2 && y < 2 + ROWS;

export function createNav(patch: Patch) {
  let more = 0;
  let moreOf = '';
  let hold: { x: number; id: string; at: number } | null = null;
  const first = () => { const c = patch.chain?.nodes ?? []; return Math.max(0, Math.min(c.indexOf(patch.node!) - W / 2, c.length - W)); };
  const at = (x: number) => patch.chain?.nodes[x + first()];
  const root = (x: number) => (x >= 8 && x < 15 && patch.tree.roots.length > 1 ? patch.tree.roots[x - 8] : undefined);
  const skip = () => (moreOf === patch.sel ? more : 0);

  /** go inside if it's been held long enough. Checked each frame and on release: a slow frame mustn't lose it. */
  const tick = (now: number) => {
    if (!hold || now - hold.at < HOLD_MS) return;
    const n = patch.byId(hold.id);
    hold = null;
    if (n?.child) { patch.select(n.child.nodes[0]); patch.message = `inside ${n.name}`; }
  };

  return {
    at,
    skip,
    param: (y: number) => patch.node?.params[y - 2 + skip()],
    toggleMore() { const n = patch.node; if (!n) return; more = n.params.length > ROWS && !skip() ? ROWS : 0; moreOf = n.id; },
    moreLevel: () => ((patch.node?.params.length ?? 0) > ROWS ? (skip() ? 12 : 5) : 0),
    release() { hold = null; },
    key(x: number, y: number, down: boolean, now: number) {
      if (!down) { if (y === 0 && hold?.x === x) { tick(now); hold = null; } return; }
      if (y === 0) {
        const hit = at(x);
        if (hit) { patch.select(hit); hold = { x, id: hit.id, at: now }; }
      } else patch.select(patch.path[x] ?? root(x)?.nodes[0]);
    },
    tick,
    /** level: how bright a function that isn't selected is */
    draw(put: Put, level: (n: Node) => number) {
      const c = patch.chain;
      if (!c) return;
      c.nodes.slice(first(), first() + W).forEach((m, x) => put(x, 0, m === patch.node ? 15 : patch.off.has(m.id) ? 1 : level(m)));
      patch.path.forEach((_, x) => put(x, 1, 8));
      const top = patch.path[0]?.chain ?? c;
      for (let x = 8; x < 15; x++) { const r = root(x); if (r) put(x, 1, r === top ? 10 : 3); }
    },
    describe(x: number, y: number) {
      if (y === 0) { const m = at(x); return m ? patch.text.slice(m.at, m.end).replace(/\s+/g, ' ').slice(0, 60) + (m.child ? '   hold: go inside' : '') : ''; }
      const m = patch.path[x];
      return m ? `back out to ${m.name}` : root(x) ? `chain ${x - 7}` : '';
    },
  };
}
export type Nav = ReturnType<typeof createNav>;

/** fingers on fader rows: the column a press means, halfway if another finger is down in the row */
export function createFingers() {
  const held = new Map<number, number[]>();
  return {
    down(x: number, y: number) { const h = held.get(y) ?? []; held.set(y, [...h, x]); return h.length ? (x + h.at(-1)!) / 2 : x; },
    up(x: number, y: number) { held.set(y, (held.get(y) ?? []).filter((c) => c !== x)); },
    clear: () => held.clear(),
  };
}
