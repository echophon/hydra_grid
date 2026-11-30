// The code editor, and the marks that tie the grid to the code: the selected function, the number being
// touched, numbers that are modulated, values waiting for Capture, bypassed calls.
import { closeBrackets } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import { bracketMatching, HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorState, Prec, StateEffect, StateField, Transaction, type Range } from '@codemirror/state';
import { Decoration, EditorView, keymap, WidgetType, type DecorationSet } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import type { Mark } from './marks';
import { libIn } from './portable';

class Value extends WidgetType {
  constructor(readonly text: string) { super(); }
  eq(o: Value) { return o.text === this.text; }
  toDOM() { const s = document.createElement('span'); s.className = 'm-value'; s.textContent = this.text; return s; }
}
const setMarks = StateEffect.define<Mark[]>();
const marksField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) if (e.is(setMarks)) {
      const out: Range<Decoration>[] = [];
      for (const m of e.value) {
        if (m.kind === 'value') out.push(Decoration.widget({ widget: new Value(m.text!), side: 1 }).range(m.to));
        else if (m.to > m.from) out.push(Decoration.mark({ class: `m-${m.kind}` }).range(m.from, m.to));
      }
      deco = Decoration.set(out, true);
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

// the definitions of lfo and mod at the end: one line, until you click it
class Definitions extends WidgetType {
  constructor(readonly open: boolean) { super(); }
  eq(o: Definitions) { return o.open === this.open; }
  toDOM(view: EditorView) {
    const b = document.createElement('button');
    b.className = 'definitions';
    b.textContent = `${this.open ? '▾' : '▸'} lfo and mod, defined so it plays in any Hydra`;
    b.onmousedown = (e) => { e.preventDefault(); view.dispatch({ effects: setOpen.of(!this.open) }); };
    return b;
  }
  ignoreEvent() { return true; }
}
const setOpen = StateEffect.define<boolean>();
const foldField = StateField.define<{ open: boolean; deco: DecorationSet }>({
  create: (s) => ({ open: false, deco: fold(s, false) }),
  update(v, tr) {
    const open = tr.effects.reduce((o, e) => (e.is(setOpen) ? e.value : o), v.open);
    return tr.docChanged || open !== v.open ? { open, deco: fold(tr.state, open) } : v;
  },
  provide: (f) => [EditorView.decorations.from(f, (v) => v.deco), EditorView.atomicRanges.of((view) => view.state.field(f).deco)],
});
function fold(state: EditorState, open: boolean): DecorationSet {
  const at = libIn(state.doc.toString());
  if (!at) return Decoration.none;
  const widget = new Definitions(open);
  return Decoration.set(open ? Decoration.widget({ widget, block: true, side: -1 }).range(at[0]) : Decoration.replace({ widget, block: true }).range(...at));
}

// a tint behind the text of each line (not the empty space around it). Lowest precedence = outermost
// element, so the marks are painted over it.
const textMark = Decoration.mark({ class: 'code-text', inclusive: true });
const tint = EditorView.decorations.compute(['doc'], (state) => {
  const out: Range<Decoration>[] = [];
  for (let i = 1; i <= state.doc.lines; i++) { const l = state.doc.line(i); if (l.length) out.push(textMark.range(l.from, l.to)); }
  return Decoration.set(out);
});

const colors = HighlightStyle.define([
  { tag: t.number, color: '#ffd28a' }, { tag: t.comment, color: '#c3cad4' }, { tag: t.string, color: '#b5e08c' },
  { tag: t.keyword, color: '#d7a6ff' }, { tag: t.propertyName, color: '#9fe8e0' }, { tag: t.variableName, color: '#cfe6ff' },
]);

export function createEditor(parent: HTMLElement, on: { run(): void; capture(): void; cursor(pos: number): void; change(): void }) {
  let quiet = false;
  const view = new EditorView({
    parent,
    state: EditorState.create({
      extensions: [
        Prec.highest(keymap.of([
          { key: 'Mod-Enter', run: () => { on.run(); return true; } },
          { key: 'Ctrl-Enter', run: () => { on.run(); return true; } },
          { key: 'Ctrl-Shift-Enter', run: () => { on.capture(); return true; } },
        ])),
        history(), closeBrackets(), bracketMatching(), javascript(), syntaxHighlighting(colors), marksField, foldField, Prec.lowest(tint),
        keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
        EditorView.lineWrapping,
        EditorView.theme({}, { dark: true }),
        EditorView.updateListener.of((u) => {
          if (quiet) return;
          if (u.docChanged) on.change();
          else if (u.selectionSet) on.cursor(u.state.selection.main.head);
        }),
      ],
    }),
  });
  let shown = '';
  return {
    view,
    get text() { return view.state.doc.toString(); },
    /** replace the text, changing only what differs (so the cursor and typing history survive) */
    set(text: string) {
      const old = view.state.doc.toString();
      if (old === text) return;
      let a = 0, b = 0;
      const max = Math.min(old.length, text.length);
      while (a < max && old[a] === text[a]) a++;
      while (b < max - a && old.at(-1 - b) === text.at(-1 - b)) b++;
      quiet = true;
      view.dispatch({ changes: { from: a, to: old.length - b, insert: text.slice(a, text.length - b) }, annotations: Transaction.addToHistory.of(false) });
      quiet = false;
    },
    marks(marks: Mark[], follow?: number) {
      const sig = JSON.stringify(marks) + this.text;
      if (sig === shown) return;
      shown = sig;
      quiet = true;
      view.dispatch({ effects: [setMarks.of(marks), ...(follow === undefined || view.hasFocus ? [] : [EditorView.scrollIntoView(follow, { y: 'nearest', yMargin: 30 })])] });
      quiet = false;
    },
  };
}
