// 1 · A chain and its numbers          (x counts 0–15 across, rows 0–7 down)
// Each lit key in row 0 is one function of the chain. The brown code is the selected one.
// Try: row 0 x1 selects rotate. Slide along row 2: that's its angle.
//      Hold one key in a row and press another: halfway between.
//      row 0 x0 selects osc: rows 2, 3, 4 are frequency, sync, offset.
//      →2.5 in the code is a value you set that isn't written there yet.
// Row 6 x15 opens the presets. Lesson 2 is the next key. Row 7 x15 comes back.
osc(12, 0.08, 1.2)
  .rotate(0.6, 0.05)
  .modulate(noise(2, 0.15), 0.25)
  .color(1, 0.6, 0.8)
  .out()
