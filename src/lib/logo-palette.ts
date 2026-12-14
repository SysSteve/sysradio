import { dominantHue, edgeColor, type Pixels } from './logo-color';

export interface LogoPalette {
  hue: number | null;
  edge: string | null;
  /** Longer edge of the original image in px. */
  natural: number;
}

export type LoadedPixels = Pixels & { natural: number };

const SAMPLE = 16;
const LOAD_TIMEOUT_MS = 5000;

/** Draws the logo on a small canvas. Every failure (load, CORS, taint) gives null. */
export async function loadPixels(url: string): Promise<LoadedPixels | null> {
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = url;
    // A decode that never settles must not leave the cached promise hanging.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), LOAD_TIMEOUT_MS);
    });
    const done = await Promise.race([img.decode(), timeout]).finally(() => clearTimeout(timer));
    if (done === 'timeout') return null;
    const natural = Math.max(img.naturalWidth, img.naturalHeight);
    if (!natural) return null;
    const canvas = document.createElement('canvas');
    canvas.width = SAMPLE;
    canvas.height = SAMPLE;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, SAMPLE, SAMPLE);
    const { data, width, height } = ctx.getImageData(0, 0, SAMPLE, SAMPLE);
    return { data, width, height, natural };
  } catch {
    return null;
  }
}

/** Per-URL palette cache: single-flight, failures cached, oldest entry evicted. */
export class LogoPaletteCache {
  private entries = new Map<string, Promise<LogoPalette | null>>();

  constructor(
    private load: (url: string) => Promise<LoadedPixels | null>,
    private max = 200,
  ) {}

  get(url: string): Promise<LogoPalette | null> {
    const hit = this.entries.get(url);
    if (hit) {
      this.entries.delete(url);
      this.entries.set(url, hit);
      return hit;
    }
    const promise = this.read(url);
    this.entries.set(url, promise);
    while (this.entries.size > this.max) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
    return promise;
  }

  private async read(url: string): Promise<LogoPalette | null> {
    try {
      const px = await this.load(url);
      if (!px) return null;
      return { hue: dominantHue(px), edge: edgeColor(px), natural: px.natural };
    } catch {
      return null;
    }
  }
}
