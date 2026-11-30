// 2 · Going inside
// Bright keys in row 0 have another chain in them. Their first argument bends or masks the picture.
// Try: hold row 0 x1 (modulateScale) for a moment: now row 0 is shape, repeat, scrollX.
//      row 0 x1 selects repeat: rows 2 and 3 are how many across and down.
//      row 1 x0 goes back out.
//      hold row 0 x2 (add) to see how the second layer is made.
osc(6, 0.1, 1.4)
  .modulateScale(shape(60, 0.5, 0.5).repeat(5, 4).scrollX(0, 0.04), 1.2)
  .add(osc(20, 0.03, 0.4).mask(shape(60, 0.4, 0.3).repeat(5, 4)), 0.6)
  .modulate(noise(1.5, 0.1), 0.1)
  .out()
