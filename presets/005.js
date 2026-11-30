// 5 · Capture and presets: keeping what you found
// The grid plays on top of your code. Capture (button, or Ctrl+Shift+Enter) writes it all in.
// Try: row 0 x1 (modulate), slide row 2, and see the → in the code. Capture: it's written.
//      row 6 x15: presets. Tap = load, hold = save. Hold a dark key, like row 2 x0: that's your version.
//      row 7 x0 there undoes a load or a save. A preset you've changed since pulses.
// More parameters than four? Row 6 x6 shows the rest.
// Each preset is a file in presets/ that plays in any Hydra.
voronoi(6, 0.25, 0.3)
  .modulate(noise(2, 0.12), 0.25)
  .color(1.4, 0.65, 0.25)
  .add(voronoi(4, 0.15, 0.2).color(0.2, 0.1, 0.8).rotate(0.6), 0.7)
  .contrast(1.5)
  .out()
