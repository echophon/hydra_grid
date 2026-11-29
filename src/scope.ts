// What each of the on-screen grid's rows is, beside it: a name, a value, and a live waveform if it moves.
import type { Page } from './pages/types';

type Row = ReturnType<NonNullable<Page['rows']>>[number];
const W = 56, H = 16;
const span = (text = '') => { const s = document.createElement('span'); s.textContent = text; return s; };

export function createScope(root: HTMLElement) {
  let rows: { el: HTMLElement; name: Element; text: Element; canvas: HTMLCanvasElement; past: number[]; was: string }[] = [];
  let next = 0;
  return (data: Row[]) => {
    if (root.closest('[hidden]')) return;
    if (rows.length !== data.length) {
      root.replaceChildren();
      rows = data.map(() => {
        const el = document.createElement('div');
        const name = span(), text = span(), canvas = document.createElement('canvas');
        canvas.width = W; canvas.height = H;
        el.className = 'row';
        el.append(name, canvas, text);
        root.append(el);
        return { el, name, text, canvas, past: [], was: '' };
      });
    }
    const now = performance.now(), sample = now >= next; // 8 seconds across, whatever the frame rate
    if (sample) next = now + 8000 / W;
    data.forEach((d, i) => {
      const r = rows[i];
      const sig = JSON.stringify([d.name, d.text, d.selected, d.dim]);
      if (sig !== r.was) {
        r.was = sig;
        if (r.name.textContent !== d.name) r.past = [];
        r.name.textContent = d.name;
        r.text.textContent = d.text;
        r.el.className = `row${d.selected ? ' selected' : ''}${d.dim ? ' dim' : ''}`;
      }
      if (!sample) return;
      const g = r.canvas.getContext('2d')!;
      g.clearRect(0, 0, W, H);
      if (d.signal === undefined) { r.past = []; return; }
      r.past.push(d.signal);
      if (r.past.length > W) r.past.shift();
      g.strokeStyle = d.selected ? '#ffa52e' : '#5fd0ff';
      g.lineWidth = 1.5;
      g.beginPath();
      r.past.forEach((s, x) => g.lineTo(W - r.past.length + x, H / 2 - Math.max(-1, Math.min(1, s)) * (H / 2 - 2)));
      g.stroke();
    });
  };
}
