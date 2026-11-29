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

## In the code

| You see | It means |
|---|---|
| brown background | the selected function. Clicking in the code selects one, too |
| orange number | the number you touched last |
| `→2.5` | a value set on the grid, not in the code until **Capture** (Ctrl+Shift+Enter) |
| blue wavy underline | a modulated number |
| blue background | moved by the selected modulator |
| struck through | bypassed |

**Ctrl/Cmd+Enter** runs what you typed. The grid won't touch code that doesn't parse.
**Copy** gives plain Hydra code as you see it, without modulation. **Save** keeps everything: the grid's state goes in a
comment at the end, so the file still runs in Hydra. The current patch is also kept in the browser.

## Extensions

`await loadScript("https://…")` works as in Hydra's own editor, and so does `setFunction` in the patch. Each script
loads once, however often the code re-runs. Functions an extension defines get faders and modulation columns like
Hydra's own, and can be inserted: **row 6, x9** pages the palette on to them. Anything the grid can't know the
parameters of (plain JS like `text("hi")`, getters like `.hsv`) can still be selected, moved, bypassed and deleted;
its arguments are yours, in code. An extension runs with full access to the page: load ones you trust.

## Structure page

- **row 0** the chain. Tap = select. Bright keys contain another chain: hold to go inside.
- **row 1** where you are: tap to come back out. x8–14: the other chains, if there are several.
- **rows 2–5** the selected function's parameters, also the ones you didn't write. Hold one key and press another for
  halfway between. Dotted rows hold your own code (functions, arrays, variables), which the grid leaves alone.
- **row 6** bypass · duplicate · delete · ← · → · undo · more parameters; x8–9 page through extension
  functions; x10–15 replace the chain's source.
- **row 7** insert after the selected function; x15 goes to the modulation page.

## Modulation page

The structure page, seen through a modulator: same function, same rows. Navigate the same way on either page; x15
flips between what a parameter *is* and how it *moves*.

- **rows 0–1** exactly as on the structure page. Functions with modulation in them are brighter and pulse.
- **rows 2–5** how much the chosen modulator moves each parameter. **x0 is off.** The dim moving dot is where the number
  is now; a faintly lit row is also moved by another modulator.
- **row 6** mute this function's modulation · spread the modulator over the function's written numbers · disconnect the
  function · modulator slower · faster · undo · more parameters.
- **row 7** x0–5 the modulators: sine, ramp, pulse, decay, steps, wander. Tap = choose: the code marks what it moves in
  blue. **Hold = go inside it**: rows 2–3 are its speed and depth, rows 4–5 how much the chosen modulator moves those;
  row 0 goes to the other modulators, row 1 back out. **Hold one + tap functions in row 0** = spread it over each,
  with everything inside. x14 is the overview, x15 structure.

## Overview

Every modulator (rows) × every number in the code (columns), to play many at once.

- **x0** the modulators: press to select. **Hold one and tap another** to modulate that one.
- **x1–15, rows 0–5** tap = connect / disconnect, hold = select without changing anything. Brightness is depth.
- **row 6** the numbers: tap = select, hold = push to its maximum.
- **row 7** x0–1 bank · x2–12 a fader for what's selected (a connection's depth, a modulator's speed or, with x13, its
  depth, a number's value) · x14 disconnect what's selected, held: everything · x15 back to modulation.

## Making it yours

[`src/config.ts`](src/config.ts): palette, sources, fader ranges, modulator speeds and depths, starting patch.

## Limits

Chains inside functions and loops run, but aren't on the grid. Sources can be replaced but not bypassed. No audio
input yet.
