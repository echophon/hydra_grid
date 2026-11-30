// 4 · Order matters: move, copy, remove, bypass
// Row 6: x0 bypass · x1 duplicate · x2 delete · x3 ← · x4 → · x5 undo
// Try: row 0 x2 selects rotate. Row 6 x3 moves it before repeat: each tile stops turning by itself
//      and the whole grid turns. x4 puts it back.
//      row 0 x1 selects repeat. Row 6 x1 doubles it: repeats of repeats.
//      row 0 x4 (dim) is bypassed, so it's a comment in the code. Select it, row 6 x0 switches it on.
shape(4, 0.4, 0.02)
  .repeat(4, 3)
  .rotate(0.5, 0.06)
  .diff(osc(10, 0.08, 1.3))
  /*off .modulateScale(osc(4, 0.2), 0.8)*/
  .color(1, 0.75, 0.35)
  .out()
