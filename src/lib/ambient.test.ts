import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AMBIENT_FADE_MS,
  AMBIENT_GUARD_MS,
  AMBIENT_HOP_MS,
  AMBIENT_IDLE_MS,
  AmbientController,
  isMediaKey,
  randomPosition,
  type AmbientView,
} from './ambient';

describe('AmbientController', () => {
  let views: AmbientView[];
  let seed: number;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const make = (enabled = true, fadeMs?: number) =>
    new AmbientController({
      enabled,
      fadeMs,
      random,
      now: () => Date.now(),
      onChange: (v) => views.push(v),
    });

  beforeEach(() => {
    vi.useFakeTimers();
    views = [];
    seed = 42;
  });
  afterEach(() => vi.useRealTimers());

  it('shows after 5 minutes without input while playing on a TV', () => {
    const ambient = make();
    ambient.setPlaying(true);
    vi.advanceTimersByTime(AMBIENT_IDLE_MS - 1);
    expect(ambient.view.visible).toBe(false);
    vi.advanceTimersByTime(1);
    expect(ambient.view.visible).toBe(true);
  });

  it('never shows where it is not enabled (phone, tablet, desktop)', () => {
    const ambient = make(false);
    ambient.setPlaying(true);
    vi.advanceTimersByTime(AMBIENT_IDLE_MS * 3);
    expect(ambient.view.visible).toBe(false);
    expect(views).toEqual([]);
  });

  it('never shows by itself while nothing plays; a shown view stays when playback stops', () => {
    const ambient = make();
    vi.advanceTimersByTime(AMBIENT_IDLE_MS * 2);
    expect(ambient.view.visible).toBe(false);
    ambient.setPlaying(true);
    vi.advanceTimersByTime(AMBIENT_IDLE_MS);
    expect(ambient.view.visible).toBe(true);
    // The stage then shows the clock and "stopped" instead of vanishing.
    ambient.setPlaying(false);
    expect(ambient.view.visible).toBe(true);
    ambient.activity();
    vi.advanceTimersByTime(AMBIENT_IDLE_MS * 2);
    expect(ambient.view.visible).toBe(false);
  });

  it('stopping playback before the idle time ends it', () => {
    const ambient = make();
    ambient.setPlaying(true);
    vi.advanceTimersByTime(AMBIENT_IDLE_MS - 1000);
    ambient.setPlaying(false);
    vi.advanceTimersByTime(AMBIENT_IDLE_MS * 2);
    expect(ambient.view.visible).toBe(false);
  });

  it('open() shows at once on any device, playing or not, and keeps hopping', () => {
    const ambient = make(false);
    ambient.open();
    expect(ambient.view.visible).toBe(true);
    const first = ambient.view.position;
    vi.advanceTimersByTime(AMBIENT_HOP_MS + AMBIENT_FADE_MS);
    expect(ambient.view.position).not.toBe(first);
    expect(ambient.activity()).toBe(true);
    expect(ambient.view.visible).toBe(false);
    expect(ambient.recentlyDismissed()).toBe(true);
  });

  it('close() hides without the guard and starts a new idle period while playing', () => {
    const ambient = make();
    ambient.setPlaying(true);
    ambient.open();
    ambient.close();
    expect(ambient.view.visible).toBe(false);
    expect(ambient.recentlyDismissed()).toBe(false);
    vi.advanceTimersByTime(AMBIENT_IDLE_MS);
    expect(ambient.view.visible).toBe(true);
  });

  it('counts the idle time from the last input', () => {
    const ambient = make();
    ambient.setPlaying(true);
    vi.advanceTimersByTime(AMBIENT_IDLE_MS - 1000);
    expect(ambient.activity()).toBe(false);
    vi.advanceTimersByTime(AMBIENT_IDLE_MS - 1000);
    expect(ambient.view.visible).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(ambient.view.visible).toBe(true);
  });

  it('a key dismisses the view, is reported as consumed and starts a new idle period', () => {
    const ambient = make();
    ambient.setPlaying(true);
    vi.advanceTimersByTime(AMBIENT_IDLE_MS);
    expect(ambient.activity()).toBe(true);
    expect(ambient.view.visible).toBe(false);
    expect(ambient.activity()).toBe(false);
    vi.advanceTimersByTime(AMBIENT_IDLE_MS);
    expect(ambient.view.visible).toBe(true);
  });

  it('knows a second event of the same press (Back, click) for a moment', () => {
    const ambient = make();
    ambient.setPlaying(true);
    vi.advanceTimersByTime(AMBIENT_IDLE_MS);
    expect(ambient.recentlyDismissed()).toBe(false);
    ambient.activity();
    expect(ambient.recentlyDismissed()).toBe(true);
    vi.advanceTimersByTime(AMBIENT_GUARD_MS);
    expect(ambient.recentlyDismissed()).toBe(false);
  });

  it('hops to a new position every 60 s within the safe area, fading around the jump', () => {
    const ambient = make();
    ambient.setPlaying(true);
    vi.advanceTimersByTime(AMBIENT_IDLE_MS);
    const shownAt = Date.now();
    const seen = [ambient.view.position];
    for (let i = 1; i <= 20; i++) {
      // Fade starts on the minute mark, the jump follows half a second later.
      vi.advanceTimersByTime(i * AMBIENT_HOP_MS - 1 - (Date.now() - shownAt));
      expect(ambient.view.fading).toBe(false);
      expect(ambient.view.position).toBe(seen[seen.length - 1]);
      vi.advanceTimersByTime(1);
      expect(ambient.view.fading).toBe(true);
      expect(ambient.view.position).toBe(seen[seen.length - 1]);
      vi.advanceTimersByTime(AMBIENT_FADE_MS);
      expect(ambient.view.fading).toBe(false);
      expect(ambient.view.position).not.toBe(seen[seen.length - 1]);
      seen.push(ambient.view.position);
    }
    for (const p of seen) {
      expect(p.x).toBeGreaterThanOrEqual(0.05);
      expect(p.x).toBeLessThanOrEqual(0.95);
      expect(p.y).toBeGreaterThanOrEqual(0.05);
      expect(p.y).toBeLessThanOrEqual(0.95);
    }
    expect(new Set(seen.map((p) => `${p.x}/${p.y}`)).size).toBeGreaterThan(15);
  });

  it('reduced motion: the jump is immediate, without a fade', () => {
    const ambient = make(true, 0);
    ambient.setPlaying(true);
    vi.advanceTimersByTime(AMBIENT_IDLE_MS);
    const before = ambient.view.position;
    vi.advanceTimersByTime(AMBIENT_HOP_MS);
    expect(ambient.view.position).not.toBe(before);
    expect(views.some((v) => v.fading)).toBe(false);
  });

  it('stops hopping once dismissed', () => {
    const ambient = make();
    ambient.setPlaying(true);
    vi.advanceTimersByTime(AMBIENT_IDLE_MS);
    ambient.activity();
    const count = views.length;
    vi.advanceTimersByTime(AMBIENT_HOP_MS * 3);
    expect(views.length).toBe(count);
  });

  it('dispose cancels everything', () => {
    const ambient = make();
    ambient.setPlaying(true);
    ambient.dispose();
    vi.advanceTimersByTime(AMBIENT_IDLE_MS * 2);
    expect(ambient.view.visible).toBe(false);
  });
});

describe('helpers', () => {
  it('randomPosition stays inside the safe area at the extremes', () => {
    expect(randomPosition(() => 0)).toEqual({ x: 0.05, y: 0.05 });
    const high = randomPosition(() => 1);
    expect(high.x).toBeCloseTo(0.95);
    expect(high.y).toBeCloseTo(0.95);
  });

  it('media and volume keys are recognised', () => {
    for (const key of ['MediaPlayPause', 'MediaTrackNext', 'AudioVolumeUp']) {
      expect(isMediaKey(key)).toBe(true);
    }
    for (const key of ['Enter', 'Escape', 'ArrowLeft', 'GoBack'])
      expect(isMediaKey(key)).toBe(false);
  });
});
