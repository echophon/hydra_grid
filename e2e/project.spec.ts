import { expect, test } from '@playwright/test';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
const DIR = 'test-results/presets', URL = 'http://localhost:5182';
test.describe.configure({ mode: 'serial' });
test.use({ baseURL: URL });
test.beforeEach(() => { rmSync(DIR, { recursive: true, force: true }); mkdirSync(DIR, { recursive: true }); });
const save = (page: any, i: number, text: string) => page.evaluate(async ([i, t]: any) => { const g = (window as any).hydraGrid; g.patch.type(t); g.presets.save(i); await g.folder.done(); }, [i, text]);

test('presets are files in the project’s folder, with nothing to set up', async ({ page }) => {
  writeFileSync(`${DIR}/my sketch é.js`, 'noise(3).out()');
  await page.goto('/'); await expect(page.locator('#folder')).toHaveText('Presets: presets/');
  await save(page, 4, 'osc(9).out()'); expect(readFileSync(`${DIR}/005.js`, 'utf8')).toBe('osc(9).out()');
  await page.evaluate(() => (window as any).hydraGrid.presets.load(0));
  await save(page, 0, 'noise(4).out()'); expect(readFileSync(`${DIR}/my sketch é.js`, 'utf8')).toBe('noise(4).out()');
  writeFileSync(`${DIR}/009.js`, 'shape(3).out()');
  await page.reload(); await expect.poll(() => page.evaluate(() => (window as any).hydraGrid.presets.get(8))).toBe('shape(3).out()');
  await page.evaluate(async () => { const g = (window as any).hydraGrid; g.presets.clear(4); await g.folder.done(); });
  expect(readdirSync(DIR).sort()).toEqual(['009.js', 'my sketch é.js']); expect(readdirSync('presets').some((f: string) => readFileSync(`presets/${f}`, 'utf8') === 'osc(9).out()')).toBe(false); // the real folder is untouched
});

test('presets already in the browser come along', async ({ page }) => {
  await page.addInitScript(() => localStorage.getItem('hydra_grid:preset:2') ?? localStorage.setItem('hydra_grid:preset:2', 'voronoi(5).out()'));
  await page.goto('/'); await expect(page.locator('#folder')).toHaveText('Presets: presets/');
  expect(readFileSync(`${DIR}/003.js`, 'utf8')).toBe('voronoi(5).out()');
});

test('only this page can reach it', async ({ request }) => {
  const h = { 'x-hydra-grid': '1' }, put = (path: string, headers: Record<string, string>) => request.put(`${URL}/api/presets/${path}`, { headers, data: 'x()' }).then((r) => r.status());
  expect(await put('001.js', {})).toBe(403);
  expect(await put('001.js', { ...h, origin: 'https://example.com' })).toBe(403);
  expect(await put('001.js', { ...h, host: 'evil.example:5182' })).toBe(403);
  for (const bad of ['..%2Fx.js', '.x.js', 'x.txt', 'a%2Fb.js', '%5C..%5Cx.js']) expect(await put(bad, h)).toBe(400);
  expect(await put('%E0%A4%A.js', h)).toBe(500);
  expect(await put('001.js', { ...h, origin: URL })).toBe(200);
  expect(readdirSync(DIR)).toEqual(['001.js']); expect(existsSync('test-results/x.js')).toBe(false);
});
