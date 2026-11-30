import { expect, test, type Page } from '@playwright/test';
const key = async (p: Page, x: number, y: number, ms = 30) => {
  await p.locator(`.cell[data-x="${x}"][data-y="${y}"]`).hover();
  await p.mouse.down(); await p.waitForTimeout(ms); await p.mouse.up(); await p.waitForTimeout(80);
};
const type = async (p: Page, text: string) => { await p.locator('.cm-content').fill(text); await p.locator('.cm-content').press('ControlOrMeta+Enter'); await p.waitForTimeout(150); };
const text = (p: Page) => p.evaluate(() => (window as any).hydraGrid.patch.text as string);
let problems: string[];
test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|GL Driver/.test(m.text())) problems.push(m.text()); });
});
test.afterEach(() => expect(problems).toEqual([]));

test('a captured sketch plays in a page that has only Hydra', async ({ page }) => {
  await page.goto('/'); await page.waitForTimeout(400);
  await page.evaluate(() => { const p = (window as any).hydraGrid.patch; p.columns().forEach((c: any, i: number) => { if (i % 3 === 0) p.route(i % 6, c.key, 0.2); }); p.route(0, 'mod5:speed', 0.3); p.route(5, 'mod0:speed', 0.2); p.off.add(p.tree.nodes.find((n: any) => n.name === 'mult').id); });
  await page.locator('#capture').click();
  const sketch = await text(page);
  await page.waitForTimeout(300);
  await expect(page.locator('#error')).toHaveText('');
  await page.goto('about:blank');
  await page.setContent('<canvas id="c" width="320" height="200"></canvas>');
  await page.addScriptTag({ path: 'node_modules/hydra-synth/dist/hydra-synth.js' });
  const out = await page.evaluate(async (code) => {
    const c = document.querySelector('canvas')!, hydra = new (window as any).Hydra({ canvas: c, detectAudio: false, autoLoop: false, makeGlobal: true });
    await (0, eval)(`(async () => {\n${code}\n})()`); // as Hydra's own editor does
    const g = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext, shots: string[] = [];
    for (let i = 0; i < 4; i++) { await new Promise((r) => setTimeout(r, 120)); hydra.tick(120); const b = new Uint8Array(320 * 200 * 4); g.readPixels(0, 0, 320, 200, g.RGBA, g.UNSIGNED_BYTE, b); shots.push(b.join().slice(0, 4000)); }
    return { different: new Set(shots).size, grid: 'hydraGrid' in window };
  }, sketch);
  expect(out).toEqual({ different: 4, grid: false });
});

test('the definitions are folded into one line, open on click, and typing around them works', async ({ page }) => {
  await page.goto('/'); await page.waitForTimeout(400);
  await type(page, "let sine = lfo('sine', 0.2)\nosc(1).rotate(mod(0.2, sine(0.3))).out()");
  await page.locator('#capture').click();
  await expect(page.locator('.definitions')).toContainText('▸');
  expect(await page.locator('.cm-content').innerText()).not.toContain('function lfo');
  expect(await text(page)).toContain('function lfo');
  await expect(page.locator('.m-range')).toHaveText('[-3.1416, 3.1416]');
  await page.locator('.definitions').click();
  await expect(page.locator('.definitions')).toContainText('▾');
  expect(await page.locator('.cm-content').innerText()).toContain('function lfo');
  await page.locator('.definitions').click();
  await page.locator('#copy').click().catch(() => {});
  await type(page, 'osc(2).out()');
  expect(await text(page)).toBe('osc(2).out()');
  await expect(page.locator('.definitions')).toHaveCount(0);
  await expect(page.locator('#error')).toHaveText('');
});

test('presets are files in a folder, also after a reload', async ({ page }) => {
  // a real folder, in the browser's private file system: the picker itself can't be driven
  await page.addInitScript(() => { (window as any).showDirectoryPicker = async () => { const root = await navigator.storage.getDirectory(); const d = await root.getDirectoryHandle('sketches', { create: true }); const f = await (await d.getFileHandle('friend.js', { create: true })).createWritable(); await f.write('noise(4).out()\n'); await f.close(); return d; }; });
  const files = () => page.evaluate(async () => { const d: any = await (await navigator.storage.getDirectory()).getDirectoryHandle('sketches'); const out: Record<string, string> = {}; for await (const f of d.values()) out[f.name] = await (await f.getFile()).text(); return out; });
  await page.goto('/'); await page.waitForTimeout(400);
  await page.locator('#folder').click();
  await expect(page.locator('#folder')).toHaveText('Presets: sketches');
  await type(page, "let sine = lfo('sine', 0.2)\nosc(1).rotate(mod(0.2, sine(0.3))).out()");
  await key(page, 15, 6); await key(page, 4, 0, 450); await page.waitForTimeout(200);
  expect((await files())['005.js']).toContain('function lfo');
  expect(await text(page)).not.toContain('function lfo'); // saving leaves the code being played alone
  await key(page, 0, 0); expect(await text(page)).toBe('noise(4).out()\n');
  await page.waitForTimeout(600); await page.reload(); await page.waitForTimeout(600);
  await expect(page.locator('#folder')).toHaveText('Presets: sketches');
  await key(page, 15, 6); await key(page, 4, 0); expect(await text(page)).toContain('mod(0.2, sine(0.3), [-3.1416, 3.1416])');
  await page.waitForTimeout(150); await expect(page.locator('#error')).toHaveText('');
});
