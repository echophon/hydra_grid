import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

let problems: string[];
test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|GL Driver/.test(m.text())) problems.push(m.text()); });
});
test.afterEach(() => expect(problems).toEqual([]));

/** what a browser makes of the file: its size and length, or an error */
const play = (page: Page, file: string, type: string) => page.evaluate(async ([b64, type]) => {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const v = document.createElement('video');
  v.muted = true;
  v.src = URL.createObjectURL(new Blob([bytes], { type }));
  await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error(`can't play: ${v.error?.message}`)); });
  if (!isFinite(v.duration)) { v.currentTime = 1e9; await new Promise((ok) => { v.ondurationchange = ok; }); } // webm leaves its length out
  v.currentTime = Math.min(1, v.duration / 2);
  await new Promise((ok) => { v.onseeked = ok; });
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const g = c.getContext('2d')!; g.drawImage(v, 0, 0, 64, 64);
  const px = g.getImageData(0, 0, 64, 64).data, colours = new Set<number>();
  for (let i = 0; i < px.length; i += 4) colours.add((px[i] >> 4) << 8 | (px[i + 1] >> 4) << 4 | px[i + 2] >> 4);
  return { width: v.videoWidth, height: v.videoHeight, seconds: v.duration, colours: colours.size };
}, [readFileSync(file).toString('base64'), type]);

for (const [width, height] of [[1280, 860], [1281, 861]]) { // an odd size too: H.264 works in pairs of pixels
  test(`Record saves the picture as an mp4 that plays, ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/'); await page.waitForTimeout(400);
    const button = page.locator('#record');
    await expect(button).toHaveText('Record');
    await button.click();
    await expect(button).toHaveClass(/on/);
    await expect(button).toContainText('Stop 0:01', { timeout: 3000 });
    await page.setViewportSize({ width: 900, height: 700 }); // the picture keeps its size until the take ends
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => { const c = document.querySelector('#out') as HTMLCanvasElement; return [c.width, c.height]; })).toEqual([width, height]);
    const saved = page.waitForEvent('download');
    await button.click();
    const download = await saved;
    expect(download.suggestedFilename()).toMatch(/^hydra_grid \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.mp4$/);
    const file = await download.path();
    await download.saveAs(`test-results/take-${width}.mp4`); // to look at
    const video = await play(page, file, 'video/mp4');
    // the picture's size; H.264 may drop an odd row or column, as it works in pairs of pixels
    expect(width - video.width).toBeGreaterThanOrEqual(0); expect(width - video.width).toBeLessThanOrEqual(width % 2);
    expect(height - video.height).toBeGreaterThanOrEqual(0); expect(height - video.height).toBeLessThanOrEqual(height % 2);
    expect(video.seconds).toBeGreaterThan(1);
    expect(video.colours).toBeGreaterThan(20); // the patch, not a black or blank frame
    await expect(button).toHaveText('Record');
    await expect(page.locator('#note')).toContainText(`saved ${download.suggestedFilename()}`);
    await page.waitForTimeout(300); // then it takes the window's new size
    expect(await page.evaluate(() => (document.querySelector('#out') as HTMLCanvasElement).width)).toBe(900);
  });
}
