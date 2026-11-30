import { expect, test, type Page } from '@playwright/test';

const key = async (p: Page, x: number, y: number, ms = 30) => {
  await p.locator(`.cell[data-x="${x}"][data-y="${y}"]`).hover();
  await p.mouse.down(); await p.waitForTimeout(ms); await p.mouse.up(); await p.waitForTimeout(50);
};
const code = (p: Page) => p.evaluate(() => (window as any).hydraGrid.patch.text as string);
const marked = async (p: Page, kind: string) => (await p.locator(`.m-${kind}`).allTextContents()).join('');
const type = async (p: Page, text: string) => { await p.locator('.cm-content').fill(text); await p.locator('.cm-content').press('ControlOrMeta+Enter'); };

let problems: string[];
test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|GL Driver/.test(m.text())) problems.push(m.text()); });
  await page.goto('/');
  await page.waitForTimeout(500);
});
test.afterEach(() => expect(problems).toEqual([]));

test('the picture fills the window, shows through the editor, and moves', async ({ page }) => {
  expect(await page.locator('#out').boundingBox()).toEqual({ x: 0, y: 0, width: 1280, height: 860 });
  const code = (await page.locator('#code').boundingBox())!;
  const clip = { x: 900, y: code.y + 20, width: 300, height: 200 }; // inside the editor, right of the text
  const a = await page.screenshot({ clip });
  await page.waitForTimeout(400);
  expect((await page.screenshot({ clip })).equals(a)).toBe(false);
});

test('the reference folds away without touching the picture, and stays folded', async ({ page }) => {
  const size = () => page.evaluate(() => { const c = document.querySelector('canvas')!; return [c.width, c.height]; });
  const before = await size();
  await expect(page.locator('#grid')).toBeVisible();
  const codeBefore = (await page.locator('#code').boundingBox())!.height;
  await page.locator('#toggle').click();
  await expect(page.locator('#reference')).toBeHidden();
  expect((await page.locator('#code').boundingBox())!.height).toBeGreaterThan(codeBefore + 100);
  // the hardware still works, and what it does is still spelled out
  await page.evaluate(() => { const s = (window as any).hydraGrid.surface; s.key(2, 0, true, performance.now()); s.key(2, 0, false, performance.now()); });
  await expect(page.locator('.m-selected').first()).toContainText('add');
  await page.reload();
  await page.waitForTimeout(400);
  await expect(page.locator('#reference')).toBeHidden();
  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+g');
  await expect(page.locator('#reference')).toBeVisible();
  expect(await size()).toEqual(before);
});

test('the highlight follows the grid, and the grid follows the cursor', async ({ page }) => {
  expect(await marked(page, 'selected')).toBe('osc(12,0.1,1.6)');
  await key(page, 2, 0, 400);
  expect(await marked(page, 'selected')).toBe('src(o0)');
  await key(page, 1, 0); await key(page, 12, 2);
  expect(await marked(page, 'selected')).toMatch(/^\.rotate\(0\.8→[\d.-]+\)$/);
  expect(await marked(page, 'touched')).toBe('0.8');
  await key(page, 15, 7); await key(page, 14, 7); await key(page, 4, 0);
  expect(await marked(page, 'selected')).toBe('shape(60 ∿)'); // ∿ = modulation that isn’t in the code yet
  expect(await marked(page, 'modulated')).toBe('60');
  await page.getByText('noise', { exact: true }).last().click();
  await expect(page.locator('.m-selected').first()).toContainText('noise');
});

test('structure edits show live; values on capture; undo', async ({ page }) => {
  const start = await code(page);
  await key(page, 4, 0); await key(page, 1, 6);
  expect(await page.locator('.cm-content').innerText()).toContain('.rotate(0.2).rotate(0.2)');
  await key(page, 15, 2);
  expect(await code(page)).not.toContain('3.14');
  await page.locator('#capture').click();
  expect(await page.locator('.cm-content').innerText()).toContain('.rotate(0.2).rotate(3.14)');
  await key(page, 5, 6); await key(page, 5, 6);
  expect(await code(page)).toBe(start);
});

test('every palette key and source makes a working shader', async ({ page }) => {
  for (let x = 0; x < 15; x++) await key(page, x, 7);
  for (let x = 9; x < 15; x++) await key(page, x, 6);
  await page.waitForTimeout(500);
  expect(await page.locator('#error').textContent()).toBe('');
});

test('typing: broken code is refused and kept; the grid doesn’t move', async ({ page }) => {
  const at = await page.locator('#grid').boundingBox();
  await page.locator('.cm-content').fill('osc(8');
  await key(page, 0, 7);
  expect(await page.locator('.cm-content').innerText()).toBe('osc(8');
  expect(await page.locator('#error').textContent()).toContain('Fix the code');
  expect(await page.locator('#grid').boundingBox()).toEqual(at);
  await type(page, 'nosuch = osc(8).nosuch(1).out()');
  await expect(page.locator('#error')).toContainText('nosuch');
  await type(page, 'const n = noise(3, () => time*.1)\nspeed = 0.5\nosc([8,20], 0.1).modulate(n, 0.2).blend(o0).out(o0)');
  await expect(page.locator('#error')).toHaveText('');
  await expect.poll(() => page.evaluate(() => (window as any).hydraGrid.hydra.synth.speed)).toBe(0.5); // runs on the next frame
  await page.waitForTimeout(300);
});

test('a running camera isn’t restarted by structure edits', async ({ page }) => {
  await page.evaluate(() => { const w = window as any; w.inits = 0; navigator.mediaDevices.getUserMedia = () => { w.inits++; return new Promise(() => {}); }; });
  await page.evaluate(() => { (navigator.mediaDevices as any).enumerateDevices = async () => []; });
  await type(page, 's0.initCam()\nosc(8).add(src(s0)).out()');
  await page.waitForTimeout(200);
  const n = await page.evaluate(() => (window as any).inits);
  expect(n).toBe(1);
  await key(page, 0, 7); await key(page, 1, 7);
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => (window as any).inits)).toBe(1);
});

test('everything survives a reload', async ({ page }) => {
  await key(page, 4, 0); await key(page, 0, 6); await key(page, 15, 7); await key(page, 8, 2);
  await page.waitForTimeout(700);
  const s = await page.evaluate(() => (window as any).hydraGrid.patch.save());
  await page.reload();
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as any).hydraGrid.patch.save())).toBe(s);
  expect(await page.locator('.m-bypassed').count()).toBeGreaterThan(0);
});

for (const [width, height] of [[1280, 720], [1440, 900], [1024, 700]]) test(`everything is on screen at ${width}×${height}`, async ({ page }) => {
  await page.setViewportSize({ width, height });
  const b = (await page.locator('#grid').boundingBox())!;
  expect(b.y + b.height).toBeLessThanOrEqual(height);
  expect((await page.locator('#code').boundingBox())!.height).toBeGreaterThanOrEqual(300);
  const d = (await page.locator('#details').boundingBox())!;
  expect(d.x).toBeGreaterThanOrEqual(b.x + b.width);
  expect(d.x + d.width).toBeLessThanOrEqual(width);
});

test('the marks are painted over the text tint, not under it', async ({ page }) => {
  await key(page, 0, 2);
  for (const kind of ['selected', 'touched']) {
    const bg = await page.locator(`.m-${kind}`).first().evaluate((el) => [el, ...el.querySelectorAll('*')].map((e) => [e.className, getComputedStyle(e).backgroundColor]));
    expect(bg[0][1]).not.toBe('rgba(0, 0, 0, 0)');
    expect(bg.filter(([c]) => String(c).includes('code-text')), kind).toEqual([]);
  }
  expect(await page.locator('.code-text .m-selected').count()).toBeGreaterThan(0);
});

test('overview: select a modulator, see in the code what it moves; hold a crossing for depth', async ({ page }) => {
  await key(page, 15, 7); await key(page, 14, 7);
  await key(page, 1, 0); await key(page, 4, 0);
  await key(page, 0, 0);
  expect(await page.locator('.m-target').allTextContents()).toEqual(['12', '60']);
  expect(await page.locator('#note').textContent()).toContain('sine speed: 0.2 cycles/s   moves 2 numbers');
  await key(page, 4, 0, 450); // look
  expect(await page.locator('#note').textContent()).toContain('sine → shape #1 sides, depth: 18%');
  await key(page, 12, 7);
  expect(await page.locator('#note').textContent()).toContain('50%');
  await page.locator('.cm-content').getByText('2.9', { exact: true }).click();
  await expect(page.locator('.m-touched')).toHaveText('2.9');
  expect(await page.locator('.m-target').count()).toBe(0);
  // each modulator's name sits beside its row
  for (let y = 0; y < 6; y++) {
    const cell = (await page.locator(`.cell[data-x="15"][data-y="${y}"]`).boundingBox())!, row = (await page.locator('.row').nth(y).boundingBox())!;
    expect(Math.abs(cell.y + cell.height / 2 - row.y - row.height / 2)).toBeLessThan(3);
  }
  await page.setViewportSize({ width: 1024, height: 700 });
  const d = (await page.locator('#details').boundingBox())!;
  expect(d.x + d.width).toBeLessThanOrEqual(1024);
});

test('modulation: the structure page through a modulator', async ({ page }) => {
  await key(page, 1, 0, 400); await key(page, 2, 0); // inside modulateScale, repeat(7,7)
  expect(await marked(page, 'selected')).toBe('.repeat(7,7)');
  const names = () => page.locator('.row span:first-child').allTextContents().then((t) => t.slice(2, 6));
  const before = await names();
  expect(before.slice(0, 2)).toEqual(['repeatX', 'repeatY']);
  await key(page, 15, 7);
  expect(await marked(page, 'selected')).toBe('.repeat(7,7)');
  expect(await names()).toEqual(before);
  await key(page, 0, 7); await key(page, 10, 2); await key(page, 10, 3);
  expect(await page.locator('#note').textContent()).toContain('sine → repeat repeatY: 22%');
  await key(page, 4, 7); await key(page, 0, 7);
  expect(await marked(page, 'target')).toBe('7'); // the other one is the touched number
  await key(page, 5, 7); await key(page, 0, 7, 450);
  expect((await names())[0]).toBe('speed');
  await page.locator('.cm-content').getByText('2.9', { exact: true }).click(); // clicking in the code comes back out
  await expect(page.locator('.row span:first-child').nth(2)).toHaveText('frequency');
});
