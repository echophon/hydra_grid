// Hydra itself: runs patch code with live numbers.
import Hydra from 'hydra-synth';
import { createInputs } from './inputs';
import { findAliases, loadScript, watchFunctions } from './extensions';

export function createHydra(canvas: HTMLCanvasElement, problem: () => void = () => {}) {
  const hydra = new Hydra({ canvas, detectAudio: false, makeGlobal: true, autoLoop: false, enableStreamCapture: false, width: canvas.width, height: canvas.height });
  const synth = hydra.synth;
  Object.assign(window, { hydraSynth: hydra, _hydra: hydra, _hydraScope: window, loadScript }); // where extensions look
  watchFunctions(hydra);
  const inputs = createInputs(hydra, problem);
  let run = 0;
  return {
    synth,
    inputs,
    /** live(key, time) supplies each $('key') in the code. Rejects with the code's error. */
    async run(code: string, live: (key: string, time: number) => number, scope: Record<string, unknown> = {}) {
      const me = ++run;
      const $ = (key: string) => ({ time }: { time: number }) => live(key, time);
      // a run still waiting for a script when a newer one starts must not go on and draw over it
      const load = async (url: string) => { await loadScript(url); findAliases(hydra); if (me !== run) await new Promise(() => {}); };
      // sloppy-mode function: `speed = 2` and the like set Hydra's globals
      const fn = new Function('$', 'loadScript', ...Object.keys(scope), `return (async () => {\n${code}\n})()`);
      try { await fn($, load, ...Object.values(scope)); } catch (e) { if (me === run) throw e; }
      findAliases(hydra);
      if (me === run) inputs.settle();
      return me === run;
    },
    tick: (dtMs: number) => hydra.tick(dtMs),
    /** forget the last patch but leave its picture: the next one takes over without a black frame, and feedback carries on */
    leave() { ++run; hydra.hush(); inputs.leave(); for (const [k, v] of [['speed', 1], ['bpm', 30]]) hydra.sandbox.set(k, v); },
    /** a clean slate for another patch */
    hush() { this.leave(); (window as any).oS?.resetBuffers?.(); },
    resize(w: number, h: number) { if (w > 0 && h > 0 && (w !== canvas.width || h !== canvas.height)) hydra.setResolution(w, h); },
  };
}
