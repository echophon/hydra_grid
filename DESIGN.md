# Design

Grew out of a prototype in strudel_grid (`prototypes/hydra-grid`, variant D), 2026-11-28. Settled there with the user:

- The Hydra code is the patch. No fixed effect rows: any function, any number of times, at any depth.
- **The code highlight is essential**: always show which code the controls act on.
- Shared sketches need nothing from the grid (user, 2026-11-30): captured code carries ranges and the definitions in
  src/library.js, which must give Hydra the numbers motion.ts does (test/portable.test.ts compares them). A bypass is
  a real comment. The definitions are function declarations at the end: hoisted, so the sketch comes first.
- Presets are files in a folder (user, 2026-11-30); the folder wins over the browser's copy, and no conflict may lose
  either side.
- Presets (user, 2026-11-29): short press loads, long press saves. Loading keeps the picture (no black frame) and is undoable.
- Structure edits rewrite the code live; values are written only on Capture.
- Capture bakes everything into code (user, 2026-11-29): values, connections, modulators, mutes, bypasses. The text is
  the base, the grid's state differs from it, and Save's comment holds only the differences. Connections are written
  at the number they move, so they travel with it through cut and paste. `lfo` and `mod` are read from the text, not
  evaluated, so modulators may loop.
- A modulation matrix over every number, modulators included: many parameters at once gives emergent behavior.
- **Structure and modulation are one layout, two views** (user, 2026-11-29): `nav.ts` is one object shared by both, so
  a function and its parameters are always on the same keys. Depth is a fader with an off end: no tap-or-hold timing.
- The overview (every number at once) is kept on trial; if spread covers playing many at once, it can go.
- No kaleid or pixelate in the defaults. Painting on the grid was tried and rejected.
- An instrument must show something before the first key press.
- The picture fills the window behind a transparent editor (user, 2026-11-29; only the text is tinted). Nothing may
  shift under a finger, and showing or hiding panels must not resize the picture (that clears feedback).
- The on-screen grid and key list are a small, foldable reference: not needed once it's in your hands.

## Parts

| File | Job | Browser? |
|---|---|---|
| `tree.ts` | text ⇄ tree; edits as pieces of text; which function is which after an edit | no |
| `patch.ts` | the tree plus grid state, selection, undo, saving | no |
| `motion.ts`, `mods.ts`, `ranges.ts` | values over time | no |
| `pages/`, `surface.ts` | keys and LEDs | no |
| `marks.ts` | what to highlight | no |
| `editor.ts`, `hydra.ts`, `grid/`, `main.ts` | CodeMirror, Hydra, hardware, wiring | yes |

Hydra multiplies speeds by the total time, so a changed speed would make the picture jump. `motion.ts` accumulates
the distance travelled and gives Hydra the equivalent speed.

## Extensions

Hydra runs with `makeGlobal` because extensions use its names as globals. `extensions.ts` hears every `setFunction`
(hooked at `_addMethod`) and finds aliases; `defs.ts` keeps the known functions; `patch.refresh()` reads the code again.
Until then an unknown function is a node of type `unknown`: in the tree, with what belongs to it kept, so a session
reloaded before its extension arrives loses nothing.

## Presets folder and inputs

`folder.ts` merges the browser's presets with a `Dir`: one the user picked, or the project's `presets/` (`project.ts`,
served by `presets-server.js`). That server runs only on localhost names, for same-origin requests with our header:
presets are code that runs, so another website must not be able to write one.

`inputs.ts` starts Hydra's audio at the first use of `a`, and owns cameras: one stream per camera, kept across `leave()`
and stopped in `settle()`, after the next patch has run, if nothing shows it.
