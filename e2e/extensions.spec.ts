import { expect, test } from '@playwright/test';

// the same boilerplate real extensions use to find Hydra
const EXT = `{ window._hydra = [window.hydraSynth, window.hydra].find(h => h?.regl);
  window._hydraScope = _hydra.sandbox.makeGlobal ? window : _hydra.synth; }
window.loads = (window.loads || 0) + 1;
_hydra.synth.setFunction({ name: 'testMirror', type: 'coord', inputs: [{ name: 'pos', type: 'float', default: 0 }, { name: 'coverage', type: 'float', default: 1 }], glsl: '_st.x = abs(fract(_st.x/coverage)-0.5+pos)*coverage; return _st;' });
setFunction({ name: 'testMix', type: 'combine', inputs: [{ name: 'amount', type: 'float', default: 1 }], glsl: 'return mix(_c0, _c1, amount);' });
{ const gS = _hydraScope.osc().constructor.prototype; gS.rt = gS.rotate; _hydraScope.vor = voronoi; void width; }
window.oS = { linear: 0, setLinear() { this.linear++; } };`;
const URL_ = 'https://cdn.example/hydra-test.js';
const CODE = `await loadScript("${URL_}")
oS.setLinear()
src(o0).scale(.75).add(noise(2,1),.4).invert().testMirror().rt(0.1).testMix(vor(3),0.2).blend(o0,.3).out()`;

let problems: string[];
let fail = false;
let slow = 0;
test.beforeEach(async ({ page }) => {
  problems = []; fail = false; slow = 0;
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|GL Driver|Failed to load resource/.test(m.text())) problems.push(m.text()); });
  await page.route('https://cdn.example/**', async (r) => { if (slow) await new Promise((d) => setTimeout(d, slow)); if (fail) await r.abort(); else await r.fulfill({ contentType: 'text/javascript', body: r.request().url().includes('broken') ? 'nope.nope()' : EXT }); });
  await page.goto('/');
});
const type = async (page: any, code: string) => { await page.locator('.cm-content').fill(code); await page.locator('.cm-content').press('ControlOrMeta+Enter'); };
const key = async (page: any, x: number, y: number) => { await page.locator(`.cell[data-x="${x}"][data-y="${y}"]`).click(); await page.waitForTimeout(60); };
const g = (page: any, f: string) => page.evaluate(`(() => { const { patch, motion, hydra } = hydraGrid; return ${f}; })()`);

test('loads, gains parameters, plays, and loads only once through structure edits', async ({ page }) => {
  await type(page, CODE);
  await expect.poll(() => g(page, "patch.tree.nodes.find(n => n.name === 'testMirror').params.map(p => p.name + p.knob).join()")).toBe('postrue,coveragetrue');
  expect(await g(page, "patch.tree.nodes.find(n => n.name === 'rt').params[0].name")).toBe('angle');
  expect(await g(page, "patch.tree.nodes.find(n => n.name === 'vor').params[0].name")).toBe('scale');
  await key(page, 4, 0);
  expect(await page.locator('.m-selected').allTextContents().then((t) => t.join(''))).toBe('.testMirror()');
  await key(page, 14, 2);
  await key(page, 1, 6); await key(page, 2, 6); // duplicate, delete
  await page.waitForTimeout(300);
  expect(await page.evaluate('loads')).toBe(1);
  expect(await page.evaluate('oS.linear')).toBeGreaterThan(1);
  expect(await page.locator('#error').textContent()).toBe('');
  expect(await g(page, 'hydra.synth.o0.draw && patch.running()')).toContain("testMirror($(");
  expect(problems).toEqual([]);
});

test('what it adds can be inserted from the palette', async ({ page }) => {
  await type(page, CODE);
  await expect.poll(() => g(page, "patch.tree.nodes.find(n => n.name === 'testMirror').params.length")).toBe(2);
  await key(page, 8, 6); await key(page, 0, 7);
  expect(await g(page, 'patch.text')).toContain('src(o0).testMirror().scale');
  await key(page, 1, 7);
  expect(await g(page, 'patch.text')).toContain('.testMix(osc(8))');
  await page.waitForTimeout(200);
  expect(problems).toEqual([]);
});

test('routes to an extension’s parameter survive a reload with a slow network', async ({ page }) => {
  await type(page, CODE);
  await expect.poll(() => g(page, "patch.tree.nodes.find(n => n.name === 'testMirror').params.length")).toBe(2);
  await g(page, "patch.routes.set('0>' + patch.tree.nodes.find(n => n.name === 'testMirror').id + ':pos', 0.4)");
  await page.waitForTimeout(700);
  slow = 2500;
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(900); // long enough to autosave before it loads
  expect(await g(page, "patch.tree.nodes.find(n => n.name === 'testMirror').def.type")).toBe('unknown');
  await expect.poll(() => g(page, "patch.columns().some(c => c.n.name === 'testMirror' && patch.routed(c.key))")).toBe(true);
});

test('a run still waiting for a script never draws over a newer one', async ({ page }) => {
  slow = 800;
  await type(page, `await loadScript("${URL_}")\nwindow.stale = true\nosc(1).out()`);
  await page.waitForTimeout(200);
  await type(page, 'noise(3).out()');
  await page.waitForTimeout(1200);
  expect(await page.evaluate('window.stale')).toBeUndefined();
  expect(await page.evaluate('loads')).toBe(1);
});

test('a script that can’t load, or breaks, is reported, and running again retries', async ({ page }) => {
  fail = true;
  await type(page, CODE);
  await expect(page.locator('#error')).toContainText('couldn’t load');
  fail = false;
  await page.locator('.cm-content').press('ControlOrMeta+Enter');
  await expect(page.locator('#error')).toHaveText('');
  await expect.poll(() => page.evaluate('window.loads')).toBe(1);
  await type(page, 'await loadScript("https://cdn.example/broken.js")\nosc().out()');
  await expect(page.locator('#error')).toContainText(/broken\.js|Script error/);
});

test('setFunction in the patch itself works', async ({ page }) => {
  await type(page, "setFunction({ name: 'mine', type: 'color', inputs: [{ name: 'gain', type: 'float', default: 2 }], glsl: 'return vec4(_c0.rgb*gain, _c0.a);' })\nosc().mine().out()");
  await expect.poll(() => g(page, "patch.tree.nodes.find(n => n.name === 'mine').params.map(p => p.name + p.knob).join()")).toBe('gaintrue');
  await page.waitForTimeout(300);
  expect(problems).toEqual([]);
});
