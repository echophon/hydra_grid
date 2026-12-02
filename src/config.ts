// What you'd change to make the instrument yours.

/** row 7 of the structure page: what each key inserts after the selected function (up to 15) */
export const PALETTE = [
  '.rotate(0.2)', '.scale(1.2)', '.repeat(3,3)', '.scrollX(0,0.1)', '.scrollY(0,0.1)',
  '.modulate(noise(3),0.1)', '.modulateScale(shape(60),0.5)', '.modulateRotate(osc(8),0.4)',
  '.add(src(o0),0.4)', '.mult(osc(8),0.5)', '.blend(src(o0),0.5)', '.diff(noise(3))', '.mask(shape(60))',
  '.color(1,0.5,0.8)', '.hue(0.1)',
];

/** row 6, x9–14: what each key puts in place of the chain's source (up to 6) */
export const SOURCES = ['osc(12,0.1,1.6)', 'noise(3)', 'shape(60)', 'voronoi(5)', 'gradient(0.1)', 'src(o0)'];

/** hold a key this long to hold it rather than tap it */
export const HOLD_MS = 300;

/** how to listen. These are made for calls, and would take music for noise; on, they match Hydra's own editor. */
export const AUDIO = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };

/** the Record button: frames a second at most, and quality. Chrome's mp4 comes out at about twice bitsPerSecond:
 *  16 Mbit/s gives ~32, about 240 MB a minute. Half that already smears Hydra's gradients into blocks. */
export const RECORD = { fps: 60, bitsPerSecond: 16_000_000 };

export type Range = [min: number, max: number, log?: boolean];
const PI = Math.PI;
/** modulator speed fader, in cycles per second */
export const RATE: Range = [0.02, 8, true];
/** each modulator's starting speed: sine, ramp, pulse, decay, steps, wander */
export const RATES = [0.2, 0.2, 0.2, 0.6, 0.6, 0.2];
/** the deepest a connection goes: this much of the parameter's range, each way */
export const MAX_DEPTH = 0.5;
/** what a tap connects with */
export const TAP_DEPTH = 0.18;
/** fader ranges: 'function.param' is looked up first, then 'param' */
export const RANGES: Record<string, Range> = {
  angle: [-PI, PI], frequency: [0.5, 120, true], sync: [-1, 1], 'osc.offset': [0, PI],
  'noise.scale': [0.5, 50, true], 'noise.offset': [-1, 1], 'voronoi.scale': [0.5, 50, true], blending: [0, 2],
  sides: [2, 100, true], radius: [0, 1.5], smoothing: [0.001, 1.5], speed: [-1, 1], speedX: [-1, 1], speedY: [-1, 1],
  'scale.amount': [0.1, 10, true], xMult: [-2, 2], yMult: [-2, 2], offsetX: [0, 1], offsetY: [0, 1],
  repeatX: [0.5, 20, true], repeatY: [0.5, 20, true], reps: [0.5, 20, true], scrollX: [-1, 1], scrollY: [-1, 1],
  multiple: [-2, 2], 'modulateScale.offset': [0, 3], amount: [-1, 1], 'add.amount': [0, 1], 'mult.amount': [0, 1],
  'blend.amount': [0, 1], 'contrast.amount': [0, 4], 'saturate.amount': [0, 4], 'invert.amount': [0, 1],
  r: [-1, 2], g: [-1, 2], b: [-1, 2], a: [0, 1], hue: [0, 1],
};

export const START = `osc(12,0.1,1.6)
.modulateScale(shape(60).scale(3).repeat(7,7).scrollX(0,-0.1),0.8)
.add(src(o0).rotate(0.8).scale(1,-1)
.mask(shape(60).scale(3).repeat(5,5)).scrollY(0,0.1),0.4)
.modulateScale(noise(3),-0.5).rotate(0.2)
.mult(osc(8,0.4,2.9).modulate(noise(2)).rotate(0,0.1),0.5)
.out()
`;
