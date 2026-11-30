import { expect, test, type Page } from '@playwright/test';
const key = async (p: Page, x: number, y: number, ms = 30) => {
  await p.locator(`.cell[data-x="${x}"][data-y="${y}"]`).hover();
  await p.mouse.down(); await p.waitForTimeout(ms); await p.mouse.up(); await p.waitForTimeout(80);
};
const type = async (p: Page, text: string) => { await p.locator('.cm-content').fill(text); await p.locator('.cm-content').press('ControlOrMeta+Enter'); await p.waitForTimeout(150); };
const shown = (p: Page) => p.evaluate(() => (window as any).hydraGrid.editor.text as string);
/** the middle pixel, read right after each Hydra frame */
const watch = (p: Page) => p.evaluate(() => {
  const h = (window as any).hydraGrid.hydra, tick = h.tick, c = document.querySelector('#out') as HTMLCanvasElement, out: number[][] = [];
  (window as any).pixels = out;
  h.tick = (dt: number) => { tick(dt); const g = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext, b = new Uint8Array(4); g.readPixels(c.width >> 1, c.height >> 1, 1, 1, g.RGBA, g.UNSIGNED_BYTE, b); out.push([...b]); };
});
let problems: string[];
test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|GL Driver/.test(m.text())) problems.push(m.text()); });
  await page.goto('/'); await page.waitForTimeout(400);
});
test.afterEach(() => expect(problems).toEqual([]));

test('hold saves, tap loads without a black frame, undo, and all of it after a reload', async ({ page }) => {
  await type(page, 'speed = 3\nsolid(1,0,0).out()'); await key(page, 15, 6); await key(page, 0, 0, 450);
  await expect(page.locator('#note')).toContainText('saved as preset 1');
  await type(page, 'solid(0,1,0).out()'); await key(page, 1, 0, 450);
  await watch(page);
  await key(page, 0, 0); expect(await shown(page)).toContain('solid(1,0,0)');
  await expect(page.locator('#page')).toHaveText('structure'); await key(page, 15, 6);
  await key(page, 1, 0); expect(await shown(page)).toContain('solid(0,1,0)');
  expect(await page.evaluate(() => (window as any).hydraGrid.hydra.synth.speed)).toBe(1); // not left over from preset 1
  await page.waitForTimeout(200);
  const px = await page.evaluate(() => (window as any).pixels as number[][]);
  const colour = (p: number[]) => (p[0] > 250 && p[1] < 5 ? 'red' : p[1] > 250 && p[0] < 5 ? 'green' : `odd ${p}`);
  expect(new Set(px.map(colour))).toEqual(new Set(['red', 'green']));
  await key(page, 15, 6); await key(page, 0, 7); expect(await shown(page)).toContain('solid(1,0,0)');
  await page.waitForTimeout(700); await page.reload(); await page.waitForTimeout(400);
  await key(page, 15, 6); await key(page, 1, 0); expect(await shown(page)).toBe('solid(0,1,0).out()');
  await expect(page.locator('#error')).toHaveText('');
});

test('feedback carries on from one preset to the next', async ({ page }) => {
  await type(page, 'src(o0).out()'); await key(page, 15, 6); await key(page, 0, 0, 450);
  await type(page, 'solid(1,0,0).out()'); await page.waitForTimeout(100);
  await watch(page); await key(page, 0, 0); await page.waitForTimeout(200);
  expect((await page.evaluate(() => (window as any).pixels as number[][])).at(-1)![0]).toBeGreaterThan(240);
});
