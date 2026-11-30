// 6 · Feedback: the picture fed back into itself
// src(o0) is the frame before. What you do to it repeats every frame, so tiny numbers go a long way.
// Try: hold row 0 x3 (add) to go inside: src, scale, rotate, hue, color.
//      row 0 x1 scale: the first row a little over or under 1 = flying in or out. Two keys = finer.
//      row 0 x2 rotate: a spiral.
//      row 1 x0 back out. add's row 2 is how long the trails last. Up at 1 they barely fade.
shape(4, 0.3, 0.01)
  .diff(shape(4, 0.27, 0.01))
  .rotate(0.3, 0.12)
  .add(src(o0).scale(1.05).rotate(0.06).hue(0.02).color(0.99, 0.9, 0.97), 0.95)
  .color(1, 0.7, 0.9)
  .out()
