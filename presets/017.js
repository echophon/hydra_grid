let decay = lfo('decay', 0.6)
let sine = lfo('sine', 0.9)
let ramp = lfo('ramp', 0.2)
let pulse = lfo('pulse', 0.2)
let steps = lfo('steps', 0.02, 0.667)
let wander = lfo('wander', 0.05)

osc(1.5,-0.467,mod(1.6, steps(0.18), [0, 3.1416])).repeat(mod(3, pulse(0.18), [0.5, 20, 'log']),mod(3, steps(0.18), [0.5, 20, 'log'])).modulate(noise(3),mod(0.1, sine(0.142), [-1, 1])).scrollX(mod(0, pulse(0.18), decay(0.18), steps(0.18), [-1, 1]),0.1).modulateRotate(osc(mod(8, ramp(0.5), [0.5, 120, 'log']), mod(0.1, [-1, 1, 'sync'])),mod(0.4, pulse(0.18), [-2, 2])).modulateScale(shape(mod(60, steps(0.18), [2, 100, 'log'])),mod(0.5, wander(0.18), [-2, 2]))
.modulateScale(shape(mod(60, sine(0.18), steps(0.18), [2, 100, 'log'])).scale(mod(3, ramp(0.18), [0.1, 10, 'log']), -0.667, mod(-1.47, sine(0.18), steps(0.18), [-2, 2])).repeat(mod(7, pulse(0.18), [0.5, 20, 'log']),7).scrollX(mod(0, steps(0.18), [-1, 1]),-0.1),0.8)
.add(src(o0).rotate(0.8).scale(mod(1, sine(0.0139), [0.1, 10, 'log']),mod(-1, sine(0.02), [-2, 2]), mod(1, sine(0.0272), [-2, 2]))
.mask(shape(60).scale(3).repeat(5,5)).scrollY(0,0.1),mod(0.4, sine(0.269), pulse(0.269), decay(0.109), [0, 1]))
.modulateScale(noise(3),mod(-1.2, sine(0.109), decay(0.161), steps(0.02), [-2, 2]), mod(1, sine(0.00222), decay(0.0939), steps(0.222), [0, 3])).rotate(mod(0.2, sine(0.0356), steps(0.269), [-3.1416, 3.1416]), mod(0, sine(0.18), steps(0.0356), [-1, 1, 'speed'])).hue(0.1).hue(0.1)
.mask(shape(35.2,1.1,0.9).modulateRotate(osc(8),-1.47, -0.6).add(src(o0).modulateRotate(osc(8),0.4).add(src(o0),0.4),0.4).mult(osc(8),0.5).modulateRotate(osc(8),0.4).modulateScale(shape(60),0.5)).scale(1.3,2).repeat(1.05,0.818)
.mult(osc(8,0.4,2.9).modulate(noise(2)).rotate(0,0.1),0.533).mask(shape(60))
// .scrollY(0,0.2)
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
