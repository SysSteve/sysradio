import { describe, expect, it } from 'vitest';
import { contrastRatio, hslToHex } from './color';
import { sleevePalette, sleeveVars, stagePalette, type Scheme } from './sleeve';

const hues: (number | null)[] = [];
for (let h = 0; h <= 350; h += 10) hues.push(h);

function checkSleeve(h: number | null, scheme: Scheme): void {
  const p = sleevePalette(h, scheme);
  expect(contrastRatio(p.onSleeve, p.sleeve), `${h} ${scheme} text`).toBeGreaterThanOrEqual(7);
  expect(contrastRatio(p.onSleeveMuted, p.sleeve), `${h} ${scheme} muted`).toBeGreaterThanOrEqual(
    4.5,
  );
  expect(contrastRatio(p.sleeveLine, p.sleeve), `${h} ${scheme} line`).toBeGreaterThanOrEqual(3);
}

describe('sleevePalette', () => {
  it('sleeve text keeps contrast for every hue', () => {
    for (const h of hues) for (const s of ['light', 'dark'] as Scheme[]) checkSleeve(h, s);
  });
  it('neutral sleeve without a hue', () => {
    expect(sleevePalette(null, 'dark').sleeve).toBe('#252831');
    expect(sleevePalette(null, 'light').sleeve).toBe('#e8e9ed');
    checkSleeve(null, 'dark');
    checkSleeve(null, 'light');
  });
  it('dark sleeve follows the spec formula', () => {
    const d = sleevePalette(0, 'dark');
    expect(d.sleeve).toBe(hslToHex(0, 46, 17));
    expect(d.onSleeve).toBe(hslToHex(0, 30, 96));
    const l = sleevePalette(0, 'light');
    expect(l.sleeve).toBe(hslToHex(0, 58, 92));
    expect(l.onSleeve).toBe(hslToHex(0, 45, 11));
  });
});

describe('stagePalette', () => {
  it('keeps contrast for every hue and without one', () => {
    for (const h of [...hues, null]) {
      const p = stagePalette(h);
      expect(contrastRatio(p.text, p.bg), `${h} text`).toBeGreaterThanOrEqual(7);
      expect(contrastRatio(p.muted, p.bg), `${h} muted`).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('is grey without a hue', () => {
    const p = stagePalette(null);
    expect(p.bg.slice(1, 3)).toBe(p.bg.slice(3, 5));
  });
});

describe('sleeveVars', () => {
  it('exposes all custom properties', () => {
    expect(Object.keys(sleeveVars(120)).sort()).toEqual(
      [
        '--sleeve-light',
        '--on-sleeve-light',
        '--on-sleeve-muted-light',
        '--sleeve-line-light',
        '--sleeve-dark',
        '--on-sleeve-dark',
        '--on-sleeve-muted-dark',
        '--sleeve-line-dark',
        '--stage-bg',
        '--stage-text',
        '--stage-muted',
        '--stage-wave',
      ].sort(),
    );
  });
});
