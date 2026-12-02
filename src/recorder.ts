// Records the picture (the canvas alone: the code and grid float over it as HTML) to a video file.
import { RECORD } from './config';

/** the first format this browser can record, best first: mp4 (H.264) plays everywhere, webm where it can't */
export const FORMATS = ['video/mp4;codecs=avc1.640033', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
export function pick(supported: (mime: string) => boolean = (m) => MediaRecorder.isTypeSupported(m)) {
  return FORMATS.find(supported);
}

/** 2026-12-01 15.30.07: sorts by time, and no characters a file system refuses */
export function fileName(at: Date, mime: string) {
  const p = (n: number) => String(n).padStart(2, '0');
  const day = `${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())}`;
  return `hydra_grid ${day} ${p(at.getHours())}.${p(at.getMinutes())}.${p(at.getSeconds())}.${mime.startsWith('video/mp4') ? 'mp4' : 'webm'}`;
}

export type Recording = { blob: Blob; name: string; seconds: number };

export function createRecorder(canvas: HTMLCanvasElement) {
  let rec: MediaRecorder | null = null;
  let began = 0;
  const available = typeof MediaRecorder !== 'undefined' && 'captureStream' in canvas && !!pick();
  return {
    available,
    get recording() { return rec !== null; },
    /** seconds since it started */
    elapsed: () => (rec ? (performance.now() - began) / 1000 : 0),
    /** resolves with the video once stop() is called, rejects if the browser gives up */
    start(): Promise<Recording> {
      const mime = pick()!;
      const stream = canvas.captureStream(RECORD.fps);
      const r = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: RECORD.bitsPerSecond });
      const chunks: Blob[] = [];
      const at = new Date();
      rec = r;
      began = performance.now();
      const done = new Promise<Recording>((resolve, reject) => {
        r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
        r.onerror = (e: any) => reject(e.error ?? new Error('the browser stopped recording'));
        r.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          resolve({ blob: new Blob(chunks, { type: mime.split(';')[0] }), name: fileName(at, mime), seconds: (performance.now() - began) / 1000 });
        };
      }).finally(() => { if (rec === r) rec = null; });
      r.start(1000); // a chunk a second: a long take doesn't wait for one huge buffer at the end
      return done;
    },
    stop() { if (rec?.state === 'recording') rec.stop(); },
  };
}
