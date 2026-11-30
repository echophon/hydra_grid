// What to mark in the code, from the patch's state. Pure, so it can be tested.
import { keyOf, type Patch } from './patch';
import { fmt, type Param } from './tree';

export interface Mark { kind: 'selected' | 'touched' | 'modulated' | 'target' | 'bypassed' | 'range' | 'value'; from: number; to: number; text?: string }

export function marksOf(patch: Patch): Mark[] {
  const out: Mark[] = [];
  const skipSpace = (at: number) => at + (/^\s*/.exec(patch.text.slice(at))?.[0].length ?? 0);
  /** what the selected modulator moves: where the code says so, or else the number */
  const targets = (p: Param, key: string, number: boolean) => {
    if (patch.mod < 0 || !patch.depth(patch.mod, key)) return;
    const term = p.terms.find((t) => t.name === patch.mods[patch.mod]?.name);
    if (term) out.push({ kind: 'target', from: term.start, to: term.end });
    else if (number) out.push({ kind: 'target', from: p.nstart, to: p.nend });
  };
  for (const n of patch.tree.nodes) {
    if (n.id === patch.sel) out.push({ kind: 'selected', from: skipSpace(n.start), to: n.end });
    if (patch.off.has(n.id)) out.push({ kind: 'bypassed', from: skipSpace(n.start), to: n.end });
    for (const p of n.params) {
      if (p.range) out.push({ kind: 'range', from: p.range.start, to: p.range.end });
      const key = keyOf(n, p);
      if (p.written && patch.touched === key) out.push({ kind: 'touched', from: p.nstart, to: p.nend });
      if (p.written && patch.routed(key)) out.push({ kind: 'modulated', from: p.nstart, to: p.nend });
      targets(p, key, p.written && patch.touched !== key);
      const wait = p.knob && patch.waiting(key, p);
      if (wait || (!p.written && patch.routed(key))) out.push({ kind: 'value', from: p.end, to: p.end, text: p.written ? ' ∿' : ` ${p.name}∿` });
      const v = patch.moved.get(key); // a value the text doesn't show yet
      if (v !== undefined && (!p.written || fmt(v) !== fmt(p.value)))
        out.push({ kind: 'value', from: p.nend, to: p.nend, text: p.written ? `→${fmt(v)}` : ` ${p.name}→${fmt(v)}` });
    }
  }
  patch.mods.forEach((m, i) => { // the modulators' own lines
    const d = m.def;
    if (!d) return;
    if (patch.mod === i) out.push({ kind: 'target', from: d.stmt?.[0] ?? d.start, to: d.end });
    for (const [p, now, base] of [[d.speed, patch.rates[i], m.rate], [d.depth, patch.amounts[i], m.amount]] as const) {
      const key = `mod${i}:${p.name}`;
      if (!p.knob) continue;
      if (p.written && patch.touched === key) out.push({ kind: 'touched', from: p.nstart, to: p.nend });
      if (p.written && patch.routed(key)) out.push({ kind: 'modulated', from: p.nstart, to: p.nend });
      targets(p, key, p.written && patch.touched !== key && patch.mod !== i);
      if (fmt(now) !== fmt(base)) out.push({ kind: 'value', from: p.nend, to: p.nend, text: p.written ? `→${fmt(now)}` : ` ${p.name}→${fmt(now)}` });
      if (patch.waiting(key, p)) out.push({ kind: 'value', from: p.end, to: p.end, text: p.written ? ' ∿' : ` ${p.name}∿` });
    }
  });
  return out;
}
