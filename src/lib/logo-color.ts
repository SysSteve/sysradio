/** Reads a dominant hue and an edge colour from a few logo pixels (pure, no DOM). */

export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

interface Hsl {
  h: number;
  s: number;
  l: number;
}

function rgbToHsl(r: number, g: number, b: number): Hsl {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === rn) h = ((gn - bn) / d) % 6;
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

function rgbHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

const BINS = 36;

const at = (a: ArrayLike<number>, i: number): number => a[i] ?? 0;

export function dominantHue(p: Pixels): number | null {
  const weight = new Array<number>(BINS).fill(0);
  const sinSum = new Array<number>(BINS).fill(0);
  const cosSum = new Array<number>(BINS).fill(0);
  let opaque = 0;
  let colourful = 0;
  for (let i = 0; i + 3 < p.data.length; i += 4) {
    if (at(p.data, i + 3) < 128) continue;
    opaque++;
    const { h, s, l } = rgbToHsl(at(p.data, i), at(p.data, i + 1), at(p.data, i + 2));
    if (s < 0.25 || l < 0.12 || l > 0.92) continue;
    colourful++;
    const bin = Math.min(BINS - 1, Math.floor(h / 10));
    const rad = (h * Math.PI) / 180;
    weight[bin] = (weight[bin] ?? 0) + s;
    sinSum[bin] = (sinSum[bin] ?? 0) + Math.sin(rad) * s;
    cosSum[bin] = (cosSum[bin] ?? 0) + Math.cos(rad) * s;
  }
  if (opaque === 0 || colourful / opaque < 0.05) return null;
  let best = 0;
  for (let b = 1; b < BINS; b++) if ((weight[b] ?? 0) > (weight[best] ?? 0)) best = b;
  let sx = 0;
  let sy = 0;
  for (const d of [-1, 0, 1]) {
    const b = (best + d + BINS) % BINS;
    sx += cosSum[b] ?? 0;
    sy += sinSum[b] ?? 0;
  }
  const deg = (Math.atan2(sy, sx) * 180) / Math.PI;
  return (deg + 360) % 360;
}

export function edgeColor(p: Pixels): string | null {
  const counts = new Map<number, number>();
  const sample = new Map<number, string>();
  let opaque = 0;
  let total = 0;
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      if (y > 0 && y < p.height - 1 && x > 0 && x < p.width - 1) continue;
      total++;
      const i = (y * p.width + x) * 4;
      if (at(p.data, i + 3) < 128) continue;
      opaque++;
      const key =
        ((at(p.data, i) >> 4) << 8) | ((at(p.data, i + 1) >> 4) << 4) | (at(p.data, i + 2) >> 4);
      counts.set(key, (counts.get(key) ?? 0) + 1);
      if (!sample.has(key))
        sample.set(key, rgbHex(at(p.data, i), at(p.data, i + 1), at(p.data, i + 2)));
    }
  }
  if (total === 0 || opaque / total < 0.5) return null;
  let bestKey = 0;
  let bestCount = -1;
  for (const [key, count] of counts) {
    if (count > bestCount) {
      bestKey = key;
      bestCount = count;
    }
  }
  return sample.get(bestKey) ?? null;
}
