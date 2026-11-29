// Names and live waveforms beside the on-screen grid's rows.
import type { Page } from './pages/types';

type Row = ReturnType<NonNullable<Page['rows']>>[number];
const W = 76, H = 16;

export function createScope(root: HTMLElement) {
  let rows: { el: HTMLElement; rate: Element; g: CanvasRenderingContext2D; past: number[]; text: string }[] = [];
  let next = 0;
  return (data: Row[] | undefined) => {
    if (!data || root.closest('[hidden]')) { if (rows.length && !data) { root.replaceChildren(); rows = []; } return; }
    if (rows.length !== data.length) {
      root.replaceChildren();
      rows = data.map((d) => {
        const el = document.createElement('div');
        el.className = 'row';
        const name = document.createElement('span'), rate = document.createElement('span'), c = document.createElement('canvas');
        name.textContent = d.name;
        c.width = W; c.height = H;
        el.append(name, c, rate);
        root.append(el);
        return { el, rate, g: c.getContext('2d')!, past: [], text: '' };
      });
    }
    const now = performance.now(), sample = now >= next; // 8 seconds across, whatever the frame rate
    if (sample) next = now + 8000 / W;
    data.forEach((d, i) => {
      const r = rows[i];
      if (sample) { r.past.push(d.signal); if (r.past.length > W) r.past.shift(); }
      const text = d.moves ? `moves ${d.moves}` : '–';
      if (text !== r.text) { r.text = text; r.rate.textContent = text; }
      r.el.classList.toggle('selected', d.selected);
      if (!sample) return;
      r.g.clearRect(0, 0, W, H);
      r.g.strokeStyle = d.selected ? '#ffa52e' : d.moves ? '#5fd0ff' : '#6b7280';
      r.g.lineWidth = 1.5;
      r.g.beginPath();
      r.past.forEach((s, x) => r.g.lineTo(W - r.past.length + x, H / 2 - Math.max(-1, Math.min(1, s)) * (H / 2 - 2)));
      r.g.stroke();
    });
  };
}
