import { untrack } from 'svelte';
import type { AppState } from './app.svelte';
import type { LogoPalette } from './logo-palette';
import type { Station } from './types';

/** Both TV shelves use the sleeve's cache. Read one image at a time on slower devices. */
export function coverPalettes(getApp: () => AppState, getStations: () => Station[]) {
  const palettes = $state<Record<string, LogoPalette | null>>({});
  $effect(() => {
    const app = getApp();
    const logos = getStations()
      .map((s) => s.favicon)
      .filter(Boolean);
    let stopped = false;
    void (async () => {
      for (const logo of logos) {
        if (untrack(() => Object.hasOwn(palettes, logo))) continue;
        const url = app.platform.logoUrl(logo);
        if (!url) continue;
        const palette = await app.palettes.get(url);
        if (stopped) return;
        palettes[logo] = palette;
      }
    })();
    return () => {
      stopped = true;
    };
  });
  return palettes;
}
