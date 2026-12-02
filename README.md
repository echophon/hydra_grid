# hydra_grid

Play a [Hydra](https://hydra.ojack.xyz) patch from a monome grid 128. Your code is the patch: the grid edits its
structure, moves its numbers, and the code always shows you what your hands are on.

```
npm install
npm run dev        # http://localhost:5180, in Chrome or Edge (WebSerial)
```

Press **Connect grid** (stop serialosc first), or click the grid on screen.

**Grid** (Ctrl+G) folds the on-screen grid and key list away; the line beside it still says what each press does.
**Hide** (Esc) leaves only the picture. The hardware grid works either way.
**Record** saves the picture to a video in your downloads: press it again to stop. Only the picture is recorded, not the
code or grid, so you can keep playing with them on screen. No sound yet. It's an mp4 in Chrome (webm where the browser
can't make one), at the picture's size; the size stays put until you stop, even if the window changes.

**New here?** Row 6 x15 opens the presets. The top row is a course of sixteen: tap the first and read the comment in the
code. Each says what to press. Save what you make in another row.

## In the code

| You see | It means |
|---|---|
| brown background | the selected function. Clicking in the code selects one, too |
| orange number | the number you touched last |
| `→2.5` | a value set on the grid, not in the code until **Capture** (Alt+Enter) |
| blue wavy underline | a modulated number |
| `∿` | modulation that isn't in the code until **Capture** |
| blue background | the selected modulator: its line, and what it moves |
| struck through | bypassed |

**Ctrl/Cmd+Enter** runs what you typed. The grid won't touch code that doesn't parse.
**Capture** (Alt+Enter) writes everything into the code: values, modulation, modulators, mutes and bypasses.
Captured code **plays in any Hydra**, without the grid. **Copy**, **Save** and presets give you captured code too, and
leave the code you're playing as it is. The current patch is also kept in the browser, captured or not.

## Modulation in code

```js
let sine = lfo('sine', 0.2)                      // shape, speed (cycles/s, 0.2), depth (0–1, 1)
let swell = lfo(p => Math.sin(p) ** 3, 0.1)      // your own shape: p counts cycles; give a number from -1 to 1
let wander = lfo('wander', mod(0.2, sine(0.3)))  // its speed is moved by sine

osc(mod(12, sine(0.18), swell(-0.1), [0.5, 120, 'log']), mod(0.1, [-1, 1, 'sync']))
  .rotate(mute(0.2, wander(0.3), [-3.1416, 3.1416]))   // modulation muted
  /*off .scale(1.5)*/                                  // bypassed
  .hue(swell(0.1))                                     // a signal as it is
  .color(() => 1 + sine(0.3))                          // or in your own arithmetic
  .out()
```

- The range `[min, max, kind]` is what depth is a fraction of. You needn't write it: Capture does. Change it and the
  fader's range changes. Kinds: `'log'`; `'speed'` for numbers Hydra multiplies by time, so the picture doesn't jump;
  `'sync'`, an osc's speed when its frequency moves.
- Capture adds the definitions of `lfo`, `mod` and `mute` at the end (folded to one line in the editor; click to look),
  and removes them when nothing uses them. Capture rewrites them, so changes to them don't last. `() => sine(0.2)`
  means `sine` is defined further down.
- In a bypassed call, other comments are written `(* like this *)`, because comments can't nest.
- Depth is a fraction of the parameter's range: 0.5 reaches the whole range. The grid sets 0–0.5; code may go further.
- The six built-in modulators need no line. A line with the same name changes one; another name adds one, next in row 7
  (up to 8 more). Clicking a modulator's line chooses it.
- Typed code wins over the grid for what you retyped, and only that. `mod` and `lfo` with anything but plain numbers
  still run, but are your own code: the grid leaves them alone. Speed and depth can be expressions or `() => …`.

## Extensions

`await loadScript("https://…")` works as in Hydra's own editor, and so does `setFunction` in the patch. Each script
loads once, however often the code re-runs. Functions an extension defines get faders and modulation columns like
Hydra's own, and can be inserted: **row 6, x8** pages the palette on to them. Anything the grid can't know the
parameters of (plain JS like `text("hi")`, getters like `.hsv`) can still be selected, moved, bypassed and deleted;
its arguments are yours, in code. An extension runs with full access to the page: load ones you trust.

## Structure page

- **row 0** the chain. Tap = select. Bright keys contain another chain: hold to go inside.
- **row 1** where you are: tap to come back out. x8–14: the other chains, if there are several.
- **rows 2–5** the selected function's parameters, also the ones you didn't write. Hold one key and press another for
  halfway between. Dotted rows hold your own code (functions, arrays, variables), which the grid leaves alone.
- **row 6** bypass · duplicate · delete · ← · → · undo · more parameters; x7–8 page through extension
  functions; x9–14 replace the chain's source; x15 presets.
- **row 7** insert after the selected function; x15 goes to the modulation page.

## Modulation page

The structure page, seen through a modulator: same function, same rows. Navigate the same way on either page; x15
flips between what a parameter *is* and how it *moves*.

- **rows 0–1** exactly as on the structure page. Functions with modulation in them are brighter and pulse.
- **rows 2–5** how much the chosen modulator moves each parameter. **x0 is off.** The dim moving dot is where the number
  is now; a faintly lit row is also moved by another modulator.
- **row 6** mute this function's modulation · spread the modulator over the function's written numbers · disconnect the
  function · modulator slower · faster · undo · more parameters.
- **row 7** x0–5 the modulators: sine, ramp, pulse, decay, steps, wander; x6–13 your own. Tap = choose: the code marks what it moves in
  blue. **Hold = go inside it**: rows 2–3 are its speed and depth, rows 4–5 how much the chosen modulator moves those;
  row 0 goes to the other modulators, row 1 back out. **Hold one + tap functions in row 0** = spread it over each,
  with everything inside. x14 is the overview, x15 structure.

## Presets page

**Row 6, x15** on the structure and modulation pages. x15 goes back to where you were.

- **rows 0–6** 112 presets. **Tap = load**, which takes you to the structure page; **hold = save**, which doesn't. The bright one is playing; it pulses once you've changed it.
- **row 7** x0 undoes the last load, save or clear, so loading never loses unsaved work; hold x1 and tap a preset to clear it.

A preset is the whole patch as captured code, so each one is a sketch that plays in any Hydra.

They're files in this project's [`presets/`](presets) folder, one `.js` each: share them, keep them in git, use them in
other projects. The folder is the truth: files added, edited or deleted there show up when you come back to the window.
`001.js` is preset 1; other names take the first empty place. Presets that were only in the browser are written there
the first time; where both have one in the same place, yours moves to an empty one.

The **Presets** button (top) switches to any other folder. That one is remembered, and after a restart the browser may
want a click on **Reconnect**; what you save before that is written then. To come back, choose `presets/` with the
button. `HYDRA_GRID_PRESETS=/some/folder npm run dev` uses another folder from the start (`off`: none). Hosted as a
static page there's no project folder: only the button. Like any Hydra sketch, a preset is code that runs: use ones you
trust.

## Sound, mouse, camera

As in any Hydra. The microphone and camera are asked for when a sketch first uses them.

```js
a.setBins(6)                                        // a.setScale, setCutoff, setSmooth, show, hide, onBeat too
let bass = lfo(() => a.fft[0])                      // sound as a modulator: row 7, like any other
let hand = lfo(() => mouse.x / width * 2 - 1)       // and the mouse
s0.initCam()                                        // or initCam(1): the second camera
src(s0).scale(() => 1 + a.fft[0]).rotate(mod(0, bass(0.2), hand(0.5), [-3.1416, 3.1416])).out()
```

- A refused or unplugged microphone or camera is reported; **Ctrl/Cmd+Enter** asks again.
- Presets using the same camera share it, without a restart or black frame. It goes off when the patch you load doesn't
  use it. The microphone stays on once used; its settings start fresh with each preset.
- Echo cancelling, noise suppression and automatic gain are off, because they mangle music. Hydra's own editor leaves them
  on, so levels may differ there: adjust `setScale` and `setCutoff`, or turn them on in `src/config.ts`.
- At most 24 bins. To hear what the computer plays, choose a loopback device as Chrome's microphone.

## Overview

Every modulator (rows; with more than six, the ones around the chosen one) × every number in the code (columns), to play many at once.

- **x0** the modulators: press to select. **Hold one and tap another** to modulate that one.
- **x1–15, rows 0–5** tap = connect / disconnect, hold = select without changing anything. Brightness is depth.
- **row 6** the numbers: tap = select, hold = push to its maximum.
- **row 7** x0–1 bank · x2–12 a fader for what's selected (a connection's depth, a modulator's speed or, with x13, its
  depth, a number's value) · x14 disconnect what's selected, held: everything · x15 back to modulation.

## Making it yours

[`src/config.ts`](src/config.ts): palette, sources, fader ranges, modulator speeds and depths, starting patch,
recording frame rate and quality.

## Limits

Chains inside functions and loops run, but aren't on the grid. Sources can be replaced but not bypassed.
