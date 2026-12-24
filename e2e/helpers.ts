import type { Page } from '@playwright/test';

/**
 * Opens the app with a clean store; `favorites` are sample station ids (s1 … s8). `path` may
 * carry `?simulate=phone|tv|store|wayland|notify` for another platform's capabilities. `storage`
 * holds extra `sysradio:` localStorage entries, such as the test hooks `fake-title` and
 * `fake-stations` of the browser variant.
 */
export async function open(
  page: Page,
  favorites: string[] = [],
  settings: Record<string, unknown> = {},
  path = '/',
  storage: Record<string, unknown> = {},
) {
  await page.addInitScript(
    ({ ids, settings, storage }) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.clear();
      localStorage.setItem('sysradio:settings', JSON.stringify(settings));
      for (const [key, value] of Object.entries(storage))
        localStorage.setItem(`sysradio:${key}`, JSON.stringify(value));
      if (ids.length === 0) return;
      const all = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10'];
      // Minimal records; the app refreshes favourites from the (sample) directory on start.
      const favorites = ids
        .filter((id) => all.includes(id))
        .map((id) => ({
          id,
          name: id,
          url: `https://example.org/${id}.mp3`,
          homepage: '',
          favicon: '',
          tags: [],
          country: '',
          countryCode: '',
          language: '',
          codec: '',
          bitrate: 0,
        }));
      localStorage.setItem('sysradio:library', JSON.stringify({ favorites, recent: [] }));
    },
    // Holiday decorations are off unless a test asks for them, so tests do not depend on the date.
    { ids: favorites, settings: { festive: 'off', ...settings }, storage },
  );
  await page.goto(path);
}

/** Starts a winter scene right away, `at` seconds in (the canvas listens for this event). */
export async function startScene(page: Page, id: string, at = 0) {
  await page
    .getByTestId('winter-scene')
    .first()
    .evaluate((el, detail) => el.dispatchEvent(new CustomEvent('winter-scene', { detail })), {
      id,
      at,
    });
}
