# Design

Grew out of a prototype in strudel_grid (`prototypes/hydra-grid`, variant D), 2026-11-28. Settled there with the user:

- The Hydra code is the patch. No fixed effect rows: any function, any number of times, at any depth.
- **The code highlight is essential**: always show which code the controls act on.
- Structure edits rewrite the code live; values are written only on Capture.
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
