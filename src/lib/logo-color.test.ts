import { describe, expect, it } from 'vitest';
import { dominantHue, edgeColor, type Pixels } from './logo-color';
import { hexToRgb } from './color';

type Fill = string | null; // null = transparent

function make(fills: Fill[]): Pixels {
  const data = new Uint8ClampedArray(fills.length * 4);
  fills.forEach((f, i) => {
    if (f === null) return;
    const [r, g, b] = hexToRgb(f);
    data.set([r, g, b, 255], i * 4);
  });
  return { data, width: 16, height: 16 };
}

function mix(parts: [Fill, number][]): Pixels {
  const out: Fill[] = [];
  for (const [f, share] of parts) {
    for (let i = 0; i < Math.round(256 * share); i++) out.push(f);
  }
  while (out.length < 256) out.push(parts[0]?.[0] ?? null);
  return make(out.slice(0, 256));
}

const circ = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
};

describe('dominantHue', () => {
  it('of a solid red logo is about 0', () => {
    expect(circ(dominantHue(mix([['#e01010', 1]]))!, 0)).toBeLessThanOrEqual(10);
  });
  it('pink waves on white give the pink hue', () => {
    const h = dominantHue(
      mix([
        ['#ffffff', 0.7],
        ['#e8509b', 0.3],
      ]),
    );
    expect(circ(h!, 330)).toBeLessThanOrEqual(10);
  });
  it('white, grey, black or transparent logos have no hue', () => {
    for (const f of ['#ffffff', '#808080', '#000000', null] as Fill[]) {
      expect(dominantHue(mix([[f, 1]]))).toBeNull();
    }
    expect(
      dominantHue(
        mix([
          ['#ffffff', 0.97],
          ['#e01010', 0.03],
        ]),
      ),
    ).toBeNull();
  });
  it('red circle on black', () => {
    const h = dominantHue(
      mix([
        ['#111111', 0.6],
        ['#d6202a', 0.4],
      ]),
    );
    expect(circ(h!, 357)).toBeLessThanOrEqual(10);
  });
});

describe('edgeColor', () => {
  it('takes the border pixels', () => {
    const fills: Fill[] = [];
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++)
        fills.push(x === 0 || y === 0 || x === 15 || y === 15 ? '#2f7d3a' : '#ffffff');
    expect(edgeColor(make(fills))).toBe('#2f7d3a');
    const clear = fills.map((f) => (f === '#2f7d3a' ? null : f));
    expect(edgeColor(make(clear))).toBeNull();
  });
});
