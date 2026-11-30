// 3 · Building a patch
// Row 7 inserts a function after the selected one. Row 6 x9–14 replaces the chain's source.
// Try: row 7 x2 (repeat), then x7 (modulateRotate), then x14 (hue).
//      row 6 x11 makes the source a shape, x12 voronoi, x9 osc.
//      Too much? Row 6 x5 is undo, as often as you like.
// Row 7: x0–4 move and scale it · x5–7 bend it with another picture · x8–12 combine · x13–14 color
noise(3, 0.12)
  .color(1, 0.4, 0.9)
  .out()
