import type { LogoPalette, LogoPaletteCache } from './logo-palette';

/** Palette of the logo of the current station; null (neutral sleeve) while unknown. */
export class SleeveState {
  palette = $state<LogoPalette | null>(null);
  #url = '';

  constructor(private cache: Pick<LogoPaletteCache, 'get'>) {}

  /** Follow a new logo: the old palette goes at once, a late answer for an old URL is ignored. */
  follow(logoUrl: string): void {
    if (logoUrl === this.#url) return;
    this.#url = logoUrl;
    this.palette = null;
    if (!logoUrl) return;
    void this.cache.get(logoUrl).then((palette) => {
      if (this.#url === logoUrl) this.palette = palette;
    });
  }
}
