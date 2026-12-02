import './style.css';
import { START } from './config';
import { defs } from './defs';
import { createEditor } from './editor';
import { connectSerialGrid, type SerialGrid } from './grid/serial';
import { createVirtualGrid } from './grid/virtual';
import { Folder, recallDir, rememberDir, type Dir } from './folder';
import { projectDir } from './project';
import { createHydra } from './hydra';
import { marksOf } from './marks';
import { Motion } from './motion';
import { Patch } from './patch';
import { Presets } from './presets';
import { createRecorder, type Recording } from './recorder';
import { createScope } from './scope';
import { Surface } from './surface';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const KEY = 'hydra_grid:patch';

const patch = new Patch();
try { const saved = localStorage.getItem(KEY); if (saved) patch.load(saved); } catch { /* no storage, or unreadable: the start patch */ }
const motion = new Motion(patch);
const presets = new Presets({ text: () => patch.baked(), state: () => patch.save(), play }, storage(), (t) => { try { return new Patch(t).baked(); } catch { return t; } });
const surface = new Surface(patch, motion, presets);
function storage() { try { return localStorage; } catch { return undefined; } }
const canvas = $<HTMLCanvasElement>('out');
const hydra = createHydra(canvas, () => error(hydra.inputs.problem));

const note = (m: string) => { $('note').textContent = m; };
const error = (m: string) => { $('error').textContent = m; };

// ---- code
const editor = createEditor($('code'), {
  run: () => { if (commit()) { ran = ''; hydra.inputs.retry(); } }, // run again even if nothing changed
  cursor: (pos) => { if (editor.text === patch.text) surface.cursor(pos); },
  change: () => $('code').classList.toggle('dirty', editor.text !== patch.text),
});
/** take in what was typed. False (and nothing lost) if it doesn't parse. */
function commit(): boolean {
  try { patch.type(editor.text); error(''); sync(); return true; }
  catch (e: any) { error(`${e.message}. Fix the code and the grid will work again`); return false; }
}
/** show the patch's text in the editor */
function sync() { editor.set(patch.text); $('code').classList.remove('dirty'); mark(); }
function mark() {
  const clean = editor.text === patch.text; // while you type, positions don't match: no marks
  editor.marks(clean ? marksOf(patch) : [], clean ? patch.node?.at : undefined);
}
function capture() { if (commit()) { patch.capture(); sync(); note(patch.message); } }
function open(text: string) {
  try { patch.load(text); } catch (e: any) { error(`can’t open: ${e.message}`); return; }
  presets.forget();
  surface.release(); motion.reset(); hydra.hush(); ran = ''; error(''); sync();
}

/** play a preset, taking over from what's on screen */
function play(text: string) {
  patch.load(text); // throws, and changes nothing, if it doesn't parse
  motion.reset(); hydra.leave(); ran = ''; error(''); sync();
  run(); // now, not at the next frame: until it has run, Hydra has the old code and we have the new numbers
}

let ran = '';
function run() {
  const code = patch.running();
  if (code === ran) return;
  ran = code;
  if (/\bloadScript\b/.test(code) && hydra.synth.time < 1) note('loading extensions…');
  Promise.resolve().then(() => code === ran && hydra.run(code, (k, t) => motion.live(k, t), motion.scope())).then((latest) => { if (latest) { error(hydra.inputs.problem); if ($('note').textContent === 'loading extensions…') note(''); } }, (e) => error(String(e)));
}

// ---- keys
function onKey(x: number, y: number, down: boolean) {
  if (down && editor.text !== patch.text && !commit()) return; // unrun typing must parse before the grid edits it
  surface.key(x, y, down, performance.now());
  if (down && patch.text !== editor.text) sync(); // only after commit(): a key-up must not undo unrun typing
  if (patch.message) note(patch.message); else if (down) note(surface.describe(x, y));
}
const vgrid = $('grid');
const virtual = createVirtualGrid(vgrid, onKey);
const cellAt = (t: EventTarget | Element | null): [number, number] | null => {
  const d = (t as HTMLElement | null)?.dataset;
  return d?.x !== undefined ? [+d.x, +d.y!] : null;
};
// the mouse slides along faders the way fingers do
let over: [number, number] | null = null;
vgrid.addEventListener('pointerdown', (e) => { over = cellAt(e.target); });
vgrid.addEventListener('pointermove', (e) => {
  const to = over && e.buttons ? cellAt(document.elementFromPoint(e.clientX, e.clientY)) : null;
  if (!over || !to || (to[0] === over[0] && to[1] === over[1]) || to[1] !== over[1] || !surface.current.slides?.(...over) || !surface.current.slides(...to)) return;
  onKey(...over, false);
  over = to;
  onKey(...over, true);
});
const lift = () => { if (over) onKey(...over, false); over = null; };
addEventListener('pointerup', lift);
addEventListener('pointercancel', lift);
vgrid.addEventListener('pointerover', (e) => { const c = cellAt(e.target); if (c && !e.buttons) note(surface.describe(...c)); });

let device: SerialGrid | null = null;
const connected = () => { $('connect').textContent = device ? 'Disconnect grid' : 'Connect grid'; };
$('connect').onclick = async () => {
  if (device) { const d = device; device = null; connected(); await d.close(); return; }
  try {
    device = await connectSerialGrid({ onKey, onDisconnect: () => { device = null; surface.release(); connected(); } });
    connected();
  } catch (e: any) { if (e.name !== 'NotFoundError') error(`${e.message} (is serialosc holding the port?)`); }
};

// ---- buttons, files
$('capture').onclick = capture;
$('copy').onclick = async () => { if (commit()) { await navigator.clipboard.writeText(patch.baked()); note('copied: plays in any Hydra'); } };
$('save').onclick = () => {
  if (!commit()) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([patch.baked()], { type: 'text/javascript' }));
  a.download = 'patch.js';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('open').onclick = () => $('file').click();
$<HTMLInputElement>('file').onchange = async (e) => { const i = e.target as HTMLInputElement; if (i.files?.[0]) open(await i.files[0].text()); i.value = ''; };
$('code').addEventListener('drop', async (e) => { const f = e.dataTransfer?.files[0]; if (f) { e.preventDefault(); e.stopPropagation(); open(await f.text()); } }, true);
$('new').onclick = () => { if (confirm('Replace the current patch with the starting one? Save it first if you want to keep it.')) open(START); };
// ---- presets folder
const folder = new Folder(presets, storage(), error);
type Asked = Dir & { queryPermission?(o: object): Promise<string>; requestPermission?(o: object): Promise<string> };
let recalled: Asked | undefined; // last time's, waiting for permission
const RW = { mode: 'readwrite' };
const label = () => { $('folder').textContent = folder.dir ? `Presets: ${folder.dir.name}` : recalled ? `Reconnect ${recalled.name}` : 'Presets folder'; };
async function useFolder(dir: Asked, another: boolean) {
  try { note(await folder.open(dir, another)); recalled = undefined; mine(false); if (another) await rememberDir(dir); }
  catch (e: any) { error(`presets folder: ${e.message}`); }
  label();
}
$('folder').hidden = !('showDirectoryPicker' in window);
$('folder').onclick = async () => {
  if (recalled && !folder.dir) {
    try { if (await recalled.requestPermission?.(RW) === 'granted') return void useFolder(recalled, false); } catch { /* it's gone: pick another */ }
    recalled = undefined;
    return label();
  }
  try { await useFolder(await (window as any).showDirectoryPicker({ id: 'presets', ...RW }), true); }
  catch (e: any) { if (e.name !== 'AbortError') error(`presets folder: ${e.message}`); }
};
// until you choose another, the project's own presets/ folder, if this server has one
const PROJECT = 'hydra_grid:project-presets';
function mine(yes: boolean) { try { if (yes) localStorage.setItem(PROJECT, '1'); else localStorage.removeItem(PROJECT); } catch { /* private window */ } }
function wasMine() { try { return !!localStorage.getItem(PROJECT); } catch { return false; } }
void recallDir().then(async (dir: Asked | undefined) => {
  if (folder.dir) return;
  if (!dir) {
    const project = await projectDir();
    if (!project || folder.dir) return;
    try { await folder.open(project, !wasMine()); mine(true); } catch (e: any) { error(`presets folder: ${e.message}`); }
    return label();
  }
  recalled = dir;
  label();
  try { if (await dir.queryPermission?.(RW) === 'granted') await useFolder(dir, false); } catch { /* the button reconnects */ }
});
addEventListener('focus', () => { if (folder.dir) void folder.refresh(); });

// ---- record the picture to a video file
const recorder = createRecorder(canvas);
$('record').hidden = !recorder.available;
let clock = 0;
const stamp = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function recording(on: boolean) {
  $('record').classList.toggle('on', on);
  $('record').textContent = on ? `Stop ${stamp(recorder.elapsed())}` : 'Record';
}
$('record').onclick = async () => {
  if (recorder.recording) return recorder.stop();
  let take: Promise<Recording>;
  try { take = recorder.start(); } catch (e: any) { return error(`can’t record: ${e.message}`); }
  recording(true);
  clock = window.setInterval(() => recording(true), 250);
  note(`recording the picture, ${canvas.width}×${canvas.height}`);
  try {
    const { blob, name, seconds } = await take;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    note(`saved ${name} (${stamp(seconds)}, ${(blob.size / 1e6).toFixed(1)} MB) to your downloads`);
  } catch (e: any) { error(`recording stopped: ${e.message}`); }
  clearInterval(clock);
  recording(false);
  fit(); // the window may have changed size meanwhile
};
// closing or reloading the page would lose the take
addEventListener('beforeunload', (e) => { if (recorder.recording) e.preventDefault(); });

const hide = () => document.body.classList.toggle('bare');
$('hide').onclick = hide;
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') hide();
  // everywhere, not only in the code; and the editor, or a focused button, mustn't act on it too
  if (e.key === 'Enter' && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.isComposing) { e.preventDefault(); e.stopPropagation(); if (!e.repeat) capture(); }
  if (e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'g') { e.preventDefault(); reference(!!$('reference').hidden); }
}, true);

// ---- the on-screen grid and its key list: a reference you can fold away
const REF = 'hydra_grid:reference';
function reference(show: boolean) {
  if (!show) lift(); // a cell held with the mouse would never get its key-up
  $('reference').hidden = !show;
  $('toggle').setAttribute('aria-expanded', String(show));
  try { localStorage.setItem(REF, show ? 'shown' : 'hidden'); } catch { /* private window */ }
}
let showRef = true;
try { showRef = localStorage.getItem(REF) !== 'hidden'; } catch { /* shown */ }
reference(showRef);
$('toggle').onclick = () => reference(!!$('reference').hidden);

// ---- picture size = canvas size on the page
let resizing = 0;
// not while recording: a new size clears the picture, and the video keeps the size it started with
const fit = () => recorder.recording || hydra.resize(Math.round(canvas.clientWidth), Math.round(canvas.clientHeight));
new ResizeObserver(() => { clearTimeout(resizing); resizing = window.setTimeout(fit, 100); }).observe(canvas);

// ---- frame
let saved = '';
const scope = createScope($('rows'));
let saveAt = 0;
let hint = '';
let shapeError = '';
let known = 0;
let last = performance.now();
function frame(now: number) {
  requestAnimationFrame(frame); // first, so an error in one frame can't stop the show
  const dt = Math.min(100, Math.max(0, now - last));
  last = now;
  if (defs.version !== known) { known = defs.version; patch.refresh(); } // an extension added functions
  motion.tick(dt / 1000, hydra.synth.time, hydra.synth.speed);
  if (motion.error !== shapeError) { shapeError = motion.error; if (shapeError) error(shapeError); }
  run();
  hydra.tick(dt);
  const before = patch.message;
  const levels = surface.frame(now);
  if (patch.message !== before) note(patch.message);
  virtual.render(levels);
  scope(surface.current.rows?.() ?? []);
  device?.sendFrame(levels);
  if (hint !== surface.current.hint) { hint = surface.current.hint; $('page').textContent = surface.current.name; $('hint').textContent = surface.current.hint; }
  mark();
  if (now > saveAt) {
    saveAt = now + 500;
    const s = patch.save();
    if (s !== saved) { saved = s; try { localStorage.setItem(KEY, s); } catch { /* private window */ } }
  }
}
sync();
fit();
requestAnimationFrame(frame);

(window as any).hydraGrid = { patch, motion, surface, hydra, editor, presets, folder }; // for the console and tests
