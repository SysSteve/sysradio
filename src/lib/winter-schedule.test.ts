import { describe, expect, it } from 'vitest';
import {
  RARE_GAP,
  RARE_SCENE,
  SCENE_IDS,
  SceneChooser,
  firstDelay,
  nextDelay,
} from './winter-schedule';

/** Small seeded generator, so the sequences are reproducible. */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

describe('winter scene schedule', () => {
  it('first scene comes 20 to 40 seconds after the start', () => {
    expect(firstDelay(() => 0)).toBe(20_000);
    expect(firstDelay(() => 0.999999)).toBeLessThan(40_000);
  });

  it('later scenes come every 60 to 180 seconds', () => {
    expect(nextDelay(() => 0)).toBe(60_000);
    expect(nextDelay(() => 0.999999)).toBeLessThan(180_000);
  });

  it('never repeats a scene directly and spaces the rare one out', () => {
    const chooser = new SceneChooser();
    const random = seeded(42);
    const picks = Array.from({ length: 2000 }, () => chooser.pick(random));
    for (let i = 1; i < picks.length; i++) expect(picks[i]).not.toBe(picks[i - 1]);
    const rare = picks.flatMap((id, i) => (id === RARE_SCENE ? [i] : []));
    expect(rare.length).toBeGreaterThan(0);
    expect(rare[0]).toBeGreaterThanOrEqual(RARE_GAP);
    for (let i = 1; i < rare.length; i++) expect(rare[i]! - rare[i - 1]!).toBeGreaterThan(RARE_GAP);
  });

  it('uses every scene over time and the rare one is a minority', () => {
    const chooser = new SceneChooser();
    const random = seeded(7);
    const counts = new Map<string, number>();
    for (let i = 0; i < 4000; i++) {
      const id = chooser.pick(random);
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    for (const id of SCENE_IDS) expect(counts.get(id) ?? 0).toBeGreaterThan(0);
    expect(counts.get(RARE_SCENE)!).toBeLessThan(4000 / 6);
  });

  it('also holds with extreme random values', () => {
    for (const value of [0, 0.999999]) {
      const chooser = new SceneChooser();
      const picks = Array.from({ length: 50 }, () => chooser.pick(() => value));
      for (let i = 1; i < picks.length; i++) expect(picks[i]).not.toBe(picks[i - 1]);
    }
  });
});
