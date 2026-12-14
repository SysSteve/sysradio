import { describe, expect, it } from 'vitest';
import { contrastRatio, hexToRgb, hslToHex } from './color';

describe('color', () => {
  it('computes WCAG contrast', () => {
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 1);
    expect(contrastRatio('#777', '#777')).toBe(1);
  });
  it('converts hsl to hex', () => {
    expect(hslToHex(0, 100, 50)).toBe('#ff0000');
    expect(hslToHex(360, 100, 50)).toBe('#ff0000');
  });
  it('parses short and long hex', () => {
    expect(hexToRgb('#fff')).toEqual([255, 255, 255]);
    expect(hexToRgb('#2f7d3a')).toEqual([47, 125, 58]);
  });
});
