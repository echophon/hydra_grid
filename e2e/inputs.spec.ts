import { expect, test, type Page } from '@playwright/test';
test.use({ permissions: ['camera', 'microphone'], launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });
const type = async (p: Page, text: string) => { await p.locator('.cm-content').fill(text); await p.locator('.cm-content').press('ControlOrMeta+Enter'); await p.waitForTimeout(150); };
/** the middle pixel after each Hydra frame */
const watch = (p: Page) => p.evaluate(() => {
  const h = (window as any).hydraGrid.hydra, tick = h.tick, c = document.querySelector('#out') as HTMLCanvasElement, out: number[][] = [];
  (window as any).pixels = out;
  h.tick = (dt: number) => { tick(dt); const g = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext, b = new Uint8Array(4); g.readPixels(c.width >> 1, c.height >> 1, 1, 1, g.RGBA, g.UNSIGNED_BYTE, b); out.push([...b]); };
});
const lit = (p: Page) => p.evaluate(() => (window as any).pixels.at(-1).slice(0, 3).some((v: number) => v > 20));
const cam = (p: Page) => p.evaluate(() => { const w = window as any; return [w.s0, w.s1].map((s) => s.src?.srcObject?.getTracks?.()[0]?.readyState ?? null); });
const count = (p: Page) => p.evaluate(() => {
  const m = navigator.mediaDevices, real = m.getUserMedia.bind(m), w = window as any; w.asked = []; w.tracks = [];
  m.constructor.prototype.getUserMedia = async (c: any) => { w.asked.push(c.audio ? 'mic' : 'cam'); if (w.refuse) throw new DOMException('no', 'NotAllowedError'); await new Promise((r) => setTimeout(r, w.slow ?? 0)); const s = await real(c); w.tracks.push(...s.getTracks()); return s; };
});
const asked = (p: Page) => p.evaluate(() => (window as any).asked as string[]);
let problems: string[];
test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|GL Driver|AudioContext was not|ScriptProcessorNode/.test(m.text())) problems.push(m.text()); });
  await page.goto('/'); await page.waitForTimeout(400); await count(page);
});
test.afterEach(() => expect(problems).toEqual([]));

test('the microphone is asked for only by a sketch that listens, and a.fft moves the picture', async ({ page }) => {
  await type(page, 'osc(8).out()'); expect(await asked(page)).toEqual([]);
  await watch(page);
  await type(page, 'a.setScale(0.1)\na.setCutoff(0)\nsolid(() => a.fft[0] + a.fft[1] + a.fft[2] + a.fft[3]).out()');
  await expect.poll(() => page.evaluate(() => (window as any).pixels.some((p: number[]) => p[0] > 20)), { timeout: 8000 }).toBe(true); // Chrome's fake microphone beeps
  expect(await asked(page)).toEqual(['mic']);
  await expect(page.locator('#error')).toHaveText('');
});

test('a0() works, many bins don’t stop the picture, and a.show() draws', async ({ page }) => {
  await type(page, 'a.setBins(40)\na.show()\nsolid(a0(1, 0.5), a1(), () => a.fft[23]).out()');
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => (window as any).a.fft.length)).toBe(24);
  await expect(page.locator('body > canvas:not(#out)')).toBeVisible();
  await type(page, 'solid(a0(1, 0.5)).out()');
  expect(await page.evaluate(() => (window as any).a0(1, 0.5)())).toBeGreaterThanOrEqual(0.5);
});

test('sound as a modulator: routed on the grid, and the settings don’t leak into the next preset', async ({ page }) => {
  await type(page, "a.setScale(0.1)\na.setCutoff(0)\na.setBins(1)\nlet bass = lfo(() => a.fft[0])\nsolid(mod(0, bass(0.5), [0, 1])).out()");
  const top = () => page.evaluate(() => { const { motion, patch } = (window as any).hydraGrid; return motion.signal[patch.mods.findIndex((m: any) => m.name === 'bass')]; });
  await expect.poll(top, { timeout: 8000, intervals: [20] }).toBeGreaterThan(0.2);
  await page.evaluate(() => { const g = (window as any).hydraGrid; g.presets.save(0); });
  await page.evaluate(() => { const g = (window as any).hydraGrid; g.patch.type('osc(8).out()'); g.presets.save(1); g.presets.load(0); g.presets.load(1); });
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => { const { a } = window as any; return [a.bins.length, a.scale, a.cutoff]; })).toEqual([4, 10, 2]);
});

test('a microphone refused is said, not asked for again by edits, and asked for again by running', async ({ page }) => {
  await page.evaluate(() => { (window as any).refuse = true; });
  await type(page, 'solid(() => a.fft[0] + 1).rotate(0.2).out()');
  await expect(page.locator('#error')).toContainText('microphone: not allowed');
  await page.evaluate(() => { const g = (window as any).hydraGrid; g.patch.insert('.hue(0.1)'); });
  await page.waitForTimeout(200);
  expect(await asked(page)).toEqual(['mic']); await expect(page.locator('#error')).toContainText('microphone');
  await page.evaluate(() => { (window as any).refuse = false; });
  await type(page, 'solid(() => a.fft[0] + 1).out()');
  await expect(page.locator('#error')).toHaveText(''); expect(await asked(page)).toEqual(['mic', 'mic']);
});

test('mouse.x and mouse.y follow the pointer, over the editor too, in functions and modulators', async ({ page }) => {
  await watch(page);
  await type(page, 'let hand = lfo(() => mouse.x / width * 2 - 1)\nsolid(() => mouse.x / width, ({mouse}) => mouse.y / height, 0).out()');
  for (const [x, y] of [[1200, 800], [100, 100], [640, 60]]) {
    await page.mouse.move(x, y); await page.waitForTimeout(120);
    const px = await page.evaluate(() => (window as any).pixels.at(-1));
    expect(Math.abs(px[0] - (x / 1280) * 255)).toBeLessThan(3); expect(Math.abs(px[1] - (y / 860) * 255)).toBeLessThan(3);
    expect(await page.evaluate(() => (window as any).hydraGrid.motion.signal[6])).toBeCloseTo((x / 1280) * 2 - 1, 1);
  }
});

test('a camera shows, and edits and other presets with it don’t restart it', async ({ page }) => {
  await watch(page);
  await type(page, 's0.initCam()\nsrc(s0).out()');
  await expect.poll(() => lit(page)).toBe(true);
  await page.evaluate(() => { const g = (window as any).hydraGrid; g.patch.insert('.rotate(0)'); g.presets.save(0); });
  await page.waitForTimeout(150);
  await type(page, 's1.initCam()\nsrc(s1).out()'); await expect.poll(() => cam(page)).toEqual(['live', 'live']);
  await page.evaluate(() => { const g = (window as any).hydraGrid; g.presets.save(1); (window as any).pixels.length = 0; g.presets.load(0); });
  await page.waitForTimeout(200);
  expect(await cam(page)).toEqual(['live', null]);
  expect(await page.evaluate(() => (window as any).pixels.every((p: number[]) => p[0] + p[1] + p[2] > 20))).toBe(true); // no black frame
  expect(await asked(page)).toEqual(['cam']);
});

test('a camera goes off when the next preset doesn’t use it, also if it was still starting', async ({ page }) => {
  await type(page, 'solid(1,0,0).out()'); await page.evaluate(() => (window as any).hydraGrid.presets.save(0));
  for (const slow of [0, 400]) {
    await page.evaluate((s) => { (window as any).slow = s; }, slow);
    await type(page, 's0.initCam(0)\nsrc(s0).out()');
    if (!slow) await expect.poll(() => cam(page)).toEqual(['live', null]);
    await page.evaluate(() => (window as any).hydraGrid.presets.load(0)); await page.waitForTimeout(900);
    expect(await cam(page)).toEqual([null, null]);
    expect(await page.evaluate(() => (window as any).tracks.every((t: any) => t.readyState === 'ended'))).toBe(true);
  }
});

test('a camera refused is said, and running again asks again', async ({ page }) => {
  await page.evaluate(() => { (window as any).refuse = true; });
  await type(page, 's0.initCam()\nsrc(s0).out()');
  await expect(page.locator('#error')).toContainText('camera: not allowed');
  await page.evaluate(() => { (window as any).refuse = false; });
  await type(page, 's0.initCam()\nsrc(s0).rotate(0).out()');
  await expect.poll(() => cam(page)).toEqual(['live', null]); await expect(page.locator('#error')).toHaveText('');
});

test('initCanvas gives its context on every run', async ({ page }) => {
  await watch(page);
  await type(page, "let c = s0.initCanvas(100, 100)\nc.fillStyle = 'red'\nc.fillRect(0, 0, 100, 100)\nsrc(s0).out()");
  await page.evaluate(() => (window as any).hydraGrid.patch.insert('.rotate(0)')); await page.waitForTimeout(200);
  await expect(page.locator('#error')).toHaveText(''); expect(await page.evaluate(() => (window as any).pixels.at(-1)[0])).toBe(255);
});
