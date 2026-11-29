// What to mark in the code, from the patch's state. Pure, so it can be tested.
import { keyOf, type Patch } from './patch';
import { fmt } from './tree';

export interface Mark { kind: 'selected' | 'touched' | 'modulated' | 'target' | 'bypassed' | 'value'; from: number; to: number; text?: string }

export function marksOf(patch: Patch): Mark[] {
  const out: Mark[] = [];
  const skipSpace = (at: number) => at + (/^\s*/.exec(patch.text.slice(at))?.[0].length ?? 0);
  for (const n of patch.tree.nodes) {
    if (n.id === patch.sel) out.push({ kind: 'selected', from: skipSpace(n.start), to: n.end });
    if (patch.off.has(n.id)) out.push({ kind: 'bypassed', from: skipSpace(n.start), to: n.end });
    for (const p of n.params) {
      const key = keyOf(n, p);
      if (p.written && patch.touched === key) out.push({ kind: 'touched', from: p.start, to: p.end });
      if (p.written && patch.routed(key)) out.push({ kind: 'modulated', from: p.start, to: p.end });
      const target = patch.mod >= 0 && patch.depth(patch.mod, key) > 0; // what the selected modulator moves
      if (p.written && target && patch.touched !== key) out.push({ kind: 'target', from: p.start, to: p.end });
      if (!p.written && patch.routed(key)) out.push({ kind: 'value', from: p.end, to: p.end, text: ` ${p.name}∿` });
      const v = patch.moved.get(key); // a value the text doesn't show yet
      if (v !== undefined && (!p.written || fmt(v) !== fmt(p.value)))
        out.push({ kind: 'value', from: p.end, to: p.end, text: p.written ? `→${fmt(v)}` : ` ${p.name}→${fmt(v)}` });
    }
  }
  return out;
}
