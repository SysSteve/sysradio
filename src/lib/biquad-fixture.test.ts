import { describe, expect, it } from 'vitest';
import fixtureJson from '../../plugins/media/fixtures/biquad.json';
import { EQ_BANDS, bandType } from './eq';

/**
 * `plugins/media/fixtures/biquad.json` holds Chromium's own frequency responses of the equalizer
 * filters; the Kotlin tests check the native coefficients against them. Here the same numbers are
 * checked against the Web Audio formulas (Audio EQ Cookbook) and against the web equalizer's
 * bands, so the fixture cannot drift away from `eq.ts` unnoticed.
 */
interface Case {
  sampleRate: number;
  type: string;
  hz: number;
  q: number;
  gainDb: number;
  magnitude: (number | null)[];
}
const fixture = fixtureJson as { frequencies: number[]; cases: Case[] };

/** Normalised coefficients as the specification writes them (shelf slope S = 1). */
function design(c: Case): number[] {
  const f = c.hz / (c.sampleRate / 2);
  const A = 10 ** (c.gainDb / 40);
  if (f >= 1) return c.type === 'lowshelf' ? [A * A, 0, 0, 0, 0] : [1, 0, 0, 0, 0];
  const w0 = Math.PI * f;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  let b: number[];
  let a: number[];
  if (c.type === 'peaking') {
    const alpha = sin / (2 * c.q);
    b = [1 + alpha * A, -2 * cos, 1 - alpha * A];
    a = [1 + alpha / A, -2 * cos, 1 - alpha / A];
  } else {
    const alpha = sin / Math.SQRT2;
    const k = 2 * Math.sqrt(A) * alpha;
    if (c.type === 'lowshelf') {
      b = [
        A * (A + 1 - (A - 1) * cos + k),
        2 * A * (A - 1 - (A + 1) * cos),
        A * (A + 1 - (A - 1) * cos - k),
      ];
      a = [A + 1 + (A - 1) * cos + k, -2 * (A - 1 + (A + 1) * cos), A + 1 + (A - 1) * cos - k];
    } else {
      b = [
        A * (A + 1 + (A - 1) * cos + k),
        -2 * A * (A - 1 + (A + 1) * cos),
        A * (A + 1 + (A - 1) * cos - k),
      ];
      a = [A + 1 - (A - 1) * cos + k, 2 * (A - 1 - (A + 1) * cos), A + 1 - (A - 1) * cos - k];
    }
  }
  return [b[0]! / a[0]!, b[1]! / a[0]!, b[2]! / a[0]!, a[1]! / a[0]!, a[2]! / a[0]!];
}

function magnitude([b0, b1, b2, a1, a2]: number[], hz: number, sampleRate: number): number {
  const w = (2 * Math.PI * hz) / sampleRate;
  const nr = b0! + b1! * Math.cos(w) + b2! * Math.cos(2 * w);
  const ni = -(b1! * Math.sin(w) + b2! * Math.sin(2 * w));
  const dr = 1 + a1! * Math.cos(w) + a2! * Math.cos(2 * w);
  const di = -(a1! * Math.sin(w) + a2! * Math.sin(2 * w));
  return Math.hypot(nr, ni) / Math.hypot(dr, di);
}

describe('biquad fixture', () => {
  it('covers every band of the web equalizer with its filter type', () => {
    const bands = new Map(fixture.cases.map((c) => [c.hz, c.type]));
    expect([...bands.keys()].sort((x, y) => x - y)).toEqual([...EQ_BANDS]);
    EQ_BANDS.forEach((hz, i) => expect(bands.get(hz)).toBe(bandType(i)));
    expect(new Set(fixture.cases.map((c) => c.q))).toEqual(new Set([1.1]));
  });

  it('agrees with the Web Audio formulas', () => {
    let compared = 0;
    for (const c of fixture.cases) {
      const coefficients = design(c);
      fixture.frequencies.forEach((hz, k) => {
        const expected = c.magnitude[k];
        if (expected === null || expected === undefined) return;
        expect(
          magnitude(coefficients, hz, c.sampleRate),
          `${c.type} ${c.hz} Hz ${c.gainDb} dB at ${hz}`,
        ).toBeCloseTo(expected, 3);
        compared++;
      });
    }
    expect(compared).toBeGreaterThan(2000);
  });
});
