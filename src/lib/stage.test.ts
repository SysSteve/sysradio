import { describe, expect, it } from 'vitest';
import { litDots, mirrorHeights, wantsWake } from './stage';

describe('wantsWake', () => {
  it('a hidden page never holds the screen', () => {
    expect(
      wantsWake({ open: true, fullscreen: true, playing: true, visible: false, form: 'desktop' }),
    ).toBe(false);
  });

  it('wake only with stage, fullscreen and playback', () => {
    for (const open of [false, true]) {
      for (const fullscreen of [false, true]) {
        for (const playing of [false, true]) {
          expect(wantsWake({ open, fullscreen, playing, visible: true, form: 'desktop' })).toBe(
            open && fullscreen && playing,
          );
          expect(wantsWake({ open, fullscreen, playing, visible: true, form: 'phone' })).toBe(
            open && fullscreen && playing,
          );
        }
      }
    }
  });

  it('TV never asks: the player itself holds the screen while playing', () => {
    for (const open of [false, true]) {
      for (const fullscreen of [false, true]) {
        for (const playing of [false, true]) {
          expect(wantsWake({ open, fullscreen, playing, visible: true, form: 'tv' })).toBe(false);
        }
      }
    }
  });
});

describe('mirrorHeights', () => {
  it('is symmetric and bounded', () => {
    const out = mirrorHeights([0, 0.25, 0.5, 1, 2, -1], 12);
    expect(out).toHaveLength(12);
    expect(out).toEqual([...out].reverse());
    for (const v of out) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it('puts the first level in the middle and the last at the edges', () => {
    const out = mirrorHeights([1, 0.5, 0], 6);
    expect(out[2]).toBe(1);
    expect(out[3]).toBe(1);
    expect(out[0]).toBe(0);
    expect(out[5]).toBe(0);
  });

  it('rounds an odd count up to even and handles empty input', () => {
    expect(mirrorHeights([0.5, 0.5], 7)).toHaveLength(8);
    expect(mirrorHeights([], 4)).toEqual([0, 0, 0, 0]);
    expect(mirrorHeights([1], 0)).toEqual([]);
  });

  it('treats broken values as silence', () => {
    expect(mirrorHeights([Number.NaN, Infinity], 4)).toEqual([1, 0, 0, 1]);
  });
});

describe('litDots', () => {
  it('counts the seconds as lit dots, the first second already lights one', () => {
    expect(litDots(0)).toBe(1);
    expect(litDots(30)).toBe(31);
    expect(litDots(59)).toBe(60);
  });

  it('stays within 1 to 60 for odd input', () => {
    expect(litDots(-5)).toBe(1);
    expect(litDots(75)).toBe(60);
    expect(litDots(12.9)).toBe(13);
  });
});
