// Sound and cameras for sketches: Hydra's own `a` and s0.initCam(), but asked for only when a sketch uses them,
// kept running from one preset to the next, and saying what went wrong.
import { AUDIO } from './config';

const MAX_BINS = 24; // Meyda's loudness has 24 bands: with more, Hydra's audio throws every frame

export function createInputs(hydra: any, changed: () => void) {
  const win = window as any;
  let problem = '';
  const say = (m: string) => { if (m !== problem) { problem = m; changed(); } };
  const why = (e: any) => (e?.name === 'NotAllowedError' ? 'not allowed. Allow it in the address bar, then run the code again' : e?.name === 'NotFoundError' ? 'none found' : e?.message ?? String(e));

  // ---- sound
  let a: any, failed = '';
  function audio() {
    if (failed) say(failed);
    if (a) return a;
    const media = navigator.mediaDevices;
    if (!media) failed = 'microphone: the page needs https or localhost';
    else { // the constructor asks for the microphone right away: ask for it our way
      const real = media.getUserMedia.bind(media);
      media.getUserMedia = () => real({ audio: AUDIO, video: false }).catch((e) => { say(failed = `microphone: ${why(e)}`); throw e; });
      try { hydra._initAudio(); } finally { delete (media as any).getUserMedia; }
    }
    if (failed) { hydra._initAudio(); say(failed); }
    a = hydra.synth.a;
    Object.assign(a.canvas.style, { position: 'fixed', pointerEvents: 'none', display: 'none' });
    const set = a.setBins.bind(a);
    a.setBins = (n: number) => { // running the same code again must not drop to silence for a moment
      n = Math.max(1, Math.min(MAX_BINS, Math.round(n) || 4));
      const { bins, prevBins, fft } = a;
      set(n);
      if (bins.length === n) Object.assign(a, { bins, prevBins, fft });
    };
    hydra.detectAudio = true;
    return a;
  }
  const global = () => Object.defineProperty(win, 'a', {
    configurable: true, get: audio,
    set: (value) => Object.defineProperty(win, 'a', { configurable: true, writable: true, value }), // a sketch's own variable
  });
  const resetAudio = () => {
    global();
    if (!a) for (let i = 0; i < 4; i++) win[`a${i}`] = (...args: unknown[]) => { audio(); return win[`a${i}`](...args); };
    else { a.setBins(4); a.setCutoff(2); a.setSmooth(0.4); a.setScale(10); a.hide(); a.onBeat = () => {}; }
  };
  resetAudio();
  for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => { if (a?.context?.state === 'suspended') void a.context.resume(); }, true);

  // ---- cameras: one stream each, however many sources show it
  const cams = new Map<number, Promise<HTMLVideoElement>>();
  const shows = new Map<any, { cam: number; sig: string }>(); // source → what it shows, or will when the camera is ready
  const stop = (v: HTMLVideoElement) => (v.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop());
  async function open(cam: number): Promise<HTMLVideoElement> {
    const media = navigator.mediaDevices;
    if (!media) throw new Error('the page needs https or localhost');
    const list = async () => (await media.enumerateDevices()).filter((d) => d.kind === 'videoinput');
    let stream: MediaStream | undefined, all = cam < 0 ? [] : await list();
    if (cam >= 0 && all.some((d) => !d.deviceId)) { stream = await media.getUserMedia({ video: true }); all = await list(); } // before permission, the list is blank
    if (all[cam]?.deviceId || !stream) {
      stream?.getTracks().forEach((t) => t.stop());
      stream = await media.getUserMedia({ video: all[cam]?.deviceId ? { deviceId: { exact: all[cam].deviceId } } : true });
    }
    const video = document.createElement('video');
    video.muted = video.playsInline = true;
    video.srcObject = stream;
    const ready = new Promise<void>((ok) => video.addEventListener('loadeddata', () => ok(), { once: true }));
    await video.play();
    await ready;
    stream.getVideoTracks()[0].addEventListener('ended', () => { // unplugged: running the code again tries again
      cams.delete(cam);
      for (const [s, w] of shows) if (w.cam === cam) shows.delete(s);
      say('camera: disconnected. Run the code again once it’s back');
    });
    return video;
  }
  function initCam(s: any, index?: number, params?: object) {
    const cam = typeof index === 'number' ? index : -1, sig = JSON.stringify([cam, params]);
    if (shows.get(s)?.sig === sig) return;
    s.clear();
    const me = { cam, sig };
    shows.set(s, me);
    if (!cams.has(cam)) { const p = open(cam); cams.set(cam, p); p.catch(() => {}); }
    cams.get(cam)!.then((video) => {
      if (shows.get(s) !== me) return; // something else by now
      s.src = video;
      s.dynamic = true;
      s.tex = hydra.regl.texture({ data: video, ...params });
    }).catch((e) => { if (shows.get(s) === me) { shows.delete(s); say(`camera: ${why(e)}`); } });
  }

  // Every structure edit runs the whole code again: don't restart a video or camera that's already running.
  for (const s of hydra.s) {
    let last = '';
    for (const name of Object.getOwnPropertyNames(Object.getPrototypeOf(s)).filter((m) => /^init[A-Z]/.test(m))) {
      const init = s[name].bind(s);
      s[name] = (...args: unknown[]) => {
        if (name === 'initCam') { last = ''; return initCam(s, ...(args as [])); }
        if (name === 'initCanvas') last = ''; // the code draws on what this returns, every time
        else { const sig = JSON.stringify([name, ...args]); if (sig === last) return; last = sig; }
        drop(s);
        return init(...args);
      };
    }
    const clear = s.clear.bind(s), init = s.init.bind(s);
    s.init = (...args: unknown[]) => { drop(s); return init(...args); };
    s.clear = () => { last = ''; drop(s); return clear(); };
  }
  /** this source won't show the camera any more. The camera stays on: see settle */
  function drop(s: any) { if (shows.delete(s)) s.src = null; }

  return {
    get problem() { return problem; },
    /** the code has run: cameras nothing shows can go off */
    settle() {
      const used = new Set([...shows.values()].map((w) => w.cam));
      for (const [cam, p] of cams) if (!used.has(cam)) { cams.delete(cam); p.then(stop, () => {}); }
    },
    /** another patch is coming: nothing of this one's settings may stay */
    leave() { problem = ''; resetAudio(); },
    /** you ran the code yourself: ask again for what was refused */
    retry() {
      problem = '';
      for (const [cam, p] of cams) p.catch(() => cams.delete(cam));
      if (failed) { a?.canvas.remove(); a = undefined; failed = ''; hydra.detectAudio = false; resetAudio(); }
    },
  };
}
