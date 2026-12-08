import { describe, expect, it } from 'vitest';
import { isFestiveSeason } from './festive';

describe('isFestiveSeason', () => {
  it.each([
    [new Date(2026, 10, 30, 23, 59), false],
    [new Date(2026, 11, 1, 0, 0), true],
    [new Date(2026, 11, 24, 12, 0), true],
    [new Date(2027, 0, 6, 23, 59), true],
    [new Date(2027, 0, 7, 0, 0), false],
    [new Date(2026, 6, 15, 12, 0), false],
  ])('%s -> %s', (date, expected) => {
    expect(isFestiveSeason(date)).toBe(expected);
  });
});
