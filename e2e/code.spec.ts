import { expect, test, type Page } from '@playwright/test';
const key = async (p: Page, x: number, y: number, ms = 30) => {
  await p.locator(`.cell[data-x="${x}"][data-y="${y}"]`).hover();
  await p.mouse.down(); await p.waitForTimeout(ms); await p.mouse.up(); await p.waitForTimeout(50);
};
const type = async (p: Page, text: string) => { await p.locator('.cm-content').fill(text); await p.locator('.cm-content').press('ControlOrMeta+Enter'); await p.waitForTimeout(150); };
const get = (p: Page, f: string) => p.evaluate(`(() => { const { patch, motion, hydra } = window.hydraGrid; return ${f} })()`) as Promise<any>;
let problems: string[];
test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|GL Driver/.test(m.text())) problems.push(m.text()); });
  await page.goto('/'); await page.waitForTimeout(400);
});
test.afterEach(() => expect(problems).toEqual([]));

test('what the grid modulates is captured as code that plays the same, also after a reload', async ({ page }) => {
  await key(page, 15, 7); await key(page, 5, 7); await key(page, 10, 2); // wander → osc frequency
  await page.locator('#capture').click();
  await expect(page.locator('#note')).toContainText('1 connection, 1 modulator');
  const text = await get(page, 'patch.text');
  expect(text).toContain("let wander = lfo('wander', 0.2)\n\nosc(mod(12, wander(0.222), [0.5, 120, 'log']),mod(0.1, [-1, 1, 'sync']),1.6)");
  await expect(page.locator('#error')).toHaveText('');
  await expect(page.locator('.m-target').first()).toContainText('let wander');
  await page.screenshot({ path: 'test-results/code.png' });
  await page.waitForTimeout(700); await page.reload(); await page.waitForTimeout(500);
  expect(await get(page, 'patch.text')).toBe(text);
  expect(await get(page, 'localStorage.getItem("hydra_grid:patch")')).toBe(text);
  const v = '+motion.value(patch.tree.nodes[0].id + ":frequency").toFixed(6)', a = await get(page, v);
  await page.waitForTimeout(400);
  expect(await get(page, v)).not.toBe(a);
  await expect(page.locator('#error')).toHaveText('');
});

test('a modulator of your own: shape, key, edit, click', async ({ page }) => {
  await type(page, 'let up = lfo(p => 1, 1)\nosc(mod(12, up(0.2))).out()');
  expect(await get(page, 'motion.signal[6]')).toBe(1);
  await key(page, 15, 7); await key(page, 6, 7);
  await expect(page.locator('.m-target').first()).toContainText('let up');
  await type(page, 'let up = lfo(p => -0.5, 1)\nosc(mod(12, up(0.2))).out()');
  expect(await get(page, 'motion.signal[6]')).toBe(-0.5);
  await key(page, 6, 7, 400); await key(page, 15, 2); // inside it: its speed
  await page.locator('#capture').click();
  expect(await get(page, 'patch.text')).toContain('lfo(p => -0.5, 8)');
  await expect(page.locator('#error')).toHaveText('');
});

test('mistakes in a modulator are explained, and fixing them clears the message', async ({ page }) => {
  await type(page, "let up = lfo('sien')\nosc(mod(12, up(0.2))).out()");
  await expect(page.locator('#error')).toContainText('no shape called sien');
  await type(page, 'let up = lfo(p => nope(p))\nosc(mod(12, up(0.2))).out()');
  await expect(page.locator('#error')).toContainText('nope is not defined');
  await type(page, 'let up = lfo(p => p % 1)\nosc(mod(12, up(0.2))).out()');
  await expect(page.locator('#error')).toHaveText('');
});

test('signals work in your own functions', async ({ page }) => {
  await type(page, 'let up = lfo(p => 1)\nosc(() => 10 + up(5)).out()');
  await page.waitForTimeout(300);
  await expect(page.locator('#error')).toHaveText('');
});

test('Alt+Enter captures, wherever the focus is, and does nothing else', async ({ page }) => {
  for (const focus of ['.cm-content', '#new', '']) {
    await type(page, 'osc(8).out()');
    await page.evaluate((f) => { (document.activeElement as HTMLElement).blur(); if (f) (document.querySelector(f) as HTMLElement).focus(); }, focus);
    await page.evaluate(() => { const { patch } = (window as any).hydraGrid; patch.set(patch.node, patch.node.params[0], 20); });
    await page.keyboard.press('Alt+Enter'); await page.waitForTimeout(100);
    expect(await page.evaluate(() => (window as any).hydraGrid.editor.text)).toBe('osc(20).out()');
    await expect(page.locator('#note')).toContainText('captured 1 value');
  }
});
