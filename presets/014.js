// 14 · Sound: frequency bands as modulators
// Chrome asks for the microphone the first time. a.fft[0] is the lowest band, a.fft[3] the highest.
// Try: modulation page. Row 7 x6 bass, x7 mids, x8 highs: they pulse with what they hear.
//      Choose bass, then row 0 x0 and slide rows 2–4: what should the kick do?
//      Hold row 7 x8 and tap a function in row 0: spread the highs over it.
//      Too still or too wild? In the code: setScale smaller = stronger, setCutoff higher = less noise.
//      a.show() on a line of its own draws the bands.
a.setBins(4)
a.setSmooth(0.7)
a.setScale(8)
a.setCutoff(1)
let bass = lfo(() => a.fft[0])
let mids = lfo(() => a.fft[1])
let highs = lfo(() => a.fft[3])
osc(mod(10, bass(0.12), [0.5, 120, 'log']), mod(0.06, [-1, 1, 'sync']), mod(1.3, mids(0.25), [0, 3.1416]))
  .modulateScale(shape(60, mod(0.4, bass(0.15), [0, 1.5]), 0.6).repeat(5, 4), mod(0.5, bass(0.35), [-2, 2]))
  .modulateRotate(noise(2, 0.1), mod(0.3, mids(0.3), [-2, 2]))
  .diff(voronoi(mod(6, highs(0.15), [0.5, 50, 'log']), 0.3, 0.3), mod(0.3, highs(0.35)))
  .blend(src(o0).scale(mod(1.02, bass(0.03), [0.1, 10, 'log'])), 0.4)
  .out()

// ---- lfo and mod, for any Hydra (written by hydra_grid, which rewrites this part on Capture)
// lfo(shape, speed, depth): shape is a name or p => -1..1, speed in cycles per second
function lfo(shape = 'sine', speed = 0.2, depth = 1) {
  const rnd = (n, seed) => { const s = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453; return (s - Math.floor(s)) * 2 - 1 }
  const shapes = {
    sine: p => Math.sin(p * 2 * Math.PI), ramp: p => (p % 1) * 2 - 1, pulse: p => (p % 1 < 0.5 ? 1 : -1),
    decay: p => Math.exp(-5 * (p % 1)), steps: p => rnd(Math.floor(p), 1),
    wander: p => { const i = Math.floor(p), f = p - i; return rnd(i, 2) + (rnd(i + 1, 2) - rnd(i, 2)) * f * f * (3 - 2 * f) },
  }
  const me = { at: typeof shape === 'function' ? shape : shapes[shape], speed, depth, phase: 0, signal: 0 }
  const all = lfo.all = lfo.all || []
  all.push(me)
  const base = (x, props) => (typeof x !== 'function' ? x : x.sum ? x.base : +x(props))
  const sum = (x, props) => (x && x.sum ? x.sum(props) : 0)
  const tick = (props = lfo.props) => { // once per frame
    if (!props || (lfo.props && lfo.props.time === props.time)) return
    const now = performance.now() / 1000, dt = Math.min(0.1, now - (lfo.then === undefined ? now : lfo.then))
    lfo.props = { time: props.time }
    lfo.then = now
    const faster = all.map(m => 2 ** (6 * sum(m.speed, props))), deeper = all.map(m => 1 + 2 * sum(m.depth, props))
    all.forEach((m, i) => { m.phase += dt * base(m.speed, props) * faster[i] })
    all.forEach((m, i) => { m.signal = Math.max(-2, Math.min(2, (Number(m.at(m.phase)) || 0) * base(m.depth, props) * deeper[i])) })
  }
  return (amount = 1) => { const f = props => { tick(props); return me.signal * amount }; f.valueOf = () => f(); return f }
}
// mod(number, sine(0.2), …, [min, max, kind]): 0.2 = this much of the range, each way. mute(…): hold it still
function mod(number, ...by) {
  const range = by.find(Array.isArray), terms = by.filter(t => !Array.isArray(t)), frequency = mod.last
  const [min, max, kind] = range || [], a = Math.min(min, number), b = Math.max(max, number), log = kind === 'log' && number > 0
  const toPos = v => (log ? Math.log(v / a) / Math.log(b / a) : (v - a) / (b - a)), toVal = p => (log ? a * (b / a) ** p : a + (b - a) * p)
  const f = (props = lfo.props || { time: 0 }) => {
    if (!range) return number + f.sum(props)
    if (f.time === props.time) return f.out
    const now = performance.now() / 1000, rest = toPos(number), by = f.sum(props), want = Math.max(0, Math.min(1, rest + by))
    const dt = Math.min(0.1, now - (f.then === undefined ? now : f.then))
    if (f.pos === undefined) f.pos = rest
    f.pos += (want - f.pos) * (1 - Math.exp(-30 * dt))
    f.then = now
    f.value = !by && Math.abs(f.pos - rest) < 1e-4 ? number : toVal(f.pos)
    f.out = f.value
    if (kind === 'speed' || kind === 'sync') { // Hydra multiplies these by the time: add up what they travel
      const per = kind === 'sync' && frequency ? (frequency(props), frequency.value) : 1
      f.far = f.far === undefined ? f.value * per * props.time : f.far + f.value * per * (props.time - f.time)
      f.out = f.far / (per * Math.max(props.time, 1e-3))
    }
    f.time = props.time
    return f.out
  }
  f.base = number
  f.value = number
  f.sum = props => terms.reduce((s, t) => s + +(typeof t === 'function' ? t(props) : t), 0)
  f.valueOf = () => f()
  return mod.last = f
}
function mute(number, ...by) { return mod(number, ...by.filter(Array.isArray)) }
// ----
