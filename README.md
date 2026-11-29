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

Select something, then apply. The modulators always run; connecting one to a number makes the number move.

- **x0, rows 0–5** the modulators: sine, ramp, pulse, decay, steps, wander. Each pulses with its signal. Press to select:
  the code marks (in blue) every number it moves. **Hold one and tap another** to modulate that one.
- **x1–15, rows 0–5** a column per number in your code, in order. **Tap** = connect / disconnect. **Hold** = select
  without changing anything, then set its depth with the fader. Brightness is depth.
- **row 6** the numbers: tap = select (highlighted in the code), hold = push it to its maximum. They flicker as they move.
- **row 7** x0–1 bank of columns · **x2–12 a fader for whatever is selected**: a connection's depth, a modulator's speed
  (x13 switches to its overall depth, and so does what "hold one and tap another" reaches), or a number's value ·
  x14 disconnects what's selected, held: everything (undo on the structure page) · x15 back.

Clicking a number in the code selects it here too.

## Making it yours

[`src/config.ts`](src/config.ts): palette, sources, fader ranges, modulator speeds and depths, starting patch.

## Limits

Chains inside functions and loops run, but aren't on the grid. Sources can be replaced but not bypassed. No audio
input yet.
