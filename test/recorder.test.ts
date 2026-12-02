import { describe, expect, it } from 'vitest';
import { fileName, FORMATS, pick } from '../src/recorder';

describe('recorder', () => {
  it('records mp4 where the browser can, webm where it can’t', () => {
    expect(pick(() => true)).toBe('video/mp4;codecs=avc1.640033');
    expect(pick((m) => m.startsWith('video/webm'))).toBe('video/webm;codecs=vp9');
    expect(pick(() => false)).toBeUndefined();
    expect(FORMATS).not.toContain('video/mp4'); // mp4 without H.264 is VP9 inside, which QuickTime can't play
  });
  it('names files by when the take began, so they sort, with the right extension', () => {
    const at = new Date(2026, 11, 1, 9, 5, 7);
    expect(fileName(at, 'video/mp4;codecs=avc1.640033')).toBe('hydra_grid 2026-12-01 09.05.07.mp4');
    expect(fileName(at, 'video/webm;codecs=vp9')).toBe('hydra_grid 2026-12-01 09.05.07.webm');
  });
});
