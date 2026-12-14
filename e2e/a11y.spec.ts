import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { open, startScene } from './helpers';

/**
 * Every view of the app in light and dark mode (WCAG 2.2 AA). New views are added here.
 * `path` simulates another platform (`?simulate=phone|tv|store|wayland|notify`) at its `viewport`;
 * `narrow: false` skips the 320 px check (TV).
 */
const VIEWS: {
  name: string;
  favorites?: string[];
  path?: string;
  viewport?: { width: number; height: number };
  narrow?: boolean;
  prepare: (page: Page) => Promise<void>;
}[] = [
  { name: 'search (first start)', prepare: async () => {} },
  {
    name: 'search with filters open',
    prepare: async (page) => {
      await page.getByText('Filter', { exact: true }).click();
      await page.getByLabel('Land oder Region').selectOption({ label: 'Lateinamerika' });
    },
  },
  {
    name: 'favourites, playing',
    favorites: ['s1', 's2', 's7'],
    prepare: async (page) => {
      await page
        .getByRole('button', { name: /abspielen$/ })
        .first()
        .click();
      await expect(page.getByText('Beispiel-Interpret – Beispieltitel')).toBeVisible();
    },
  },
  {
    name: 'sleep timer panel',
    favorites: ['s1'],
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Schlaf-Timer' }).click();
      await expect(page.getByRole('radio', { name: '30 Minuten' })).toBeVisible();
    },
  },
  {
    name: 'favourites, empty',
    favorites: ['s1'],
    prepare: async (page) => {
      await page.getByRole('button', { name: /entfernen$/ }).click();
    },
  },
  {
    name: 'own station dialog with error',
    favorites: ['s1'],
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Sender per Adresse hinzufügen' }).click();
      await page.getByRole('button', { name: 'Prüfen und speichern' }).click();
      await expect(
        page.getByText('Bitte gib eine vollständige Adresse ein', { exact: false }),
      ).toBeVisible();
    },
  },
  {
    name: 'history',
    favorites: ['s1'],
    prepare: async (page) => {
      await page.getByRole('button', { name: /abspielen$/ }).click();
      await page.getByRole('tab', { name: 'Verlauf' }).click();
    },
  },
  {
    name: 'song history',
    favorites: ['s1'],
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Beispielwelle Pop abspielen' }).click();
      await page.getByRole('tab', { name: 'Verlauf' }).click();
      await page.getByRole('button', { name: 'Songverlauf', exact: true }).click();
      await expect(page.getByRole('list', { name: 'Songverlauf' })).toBeVisible();
    },
  },
  {
    name: 'liked songs',
    favorites: ['s1'],
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Beispielwelle Pop abspielen' }).click();
      await page.getByRole('button', { name: /als Lieblingssong markieren/ }).click();
      await page.getByRole('button', { name: 'Lieblingssongs' }).click();
      await expect(page.getByRole('list', { name: 'Lieblingssongs' })).toBeVisible();
    },
  },
  {
    name: 'phone: song history',
    favorites: ['s1'],
    path: '/?simulate=phone',
    viewport: { width: 412, height: 915 },
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Beispielwelle Pop abspielen' }).click();
      await page.getByRole('tab', { name: 'Verlauf' }).click();
      await page.getByRole('button', { name: 'Songverlauf', exact: true }).click();
      await expect(page.getByRole('list', { name: 'Songverlauf' })).toBeVisible();
    },
  },
  {
    name: 'tv: song history, a row focused',
    favorites: ['s1'],
    path: '/?simulate=tv',
    viewport: { width: 960, height: 540 },
    narrow: false,
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Beispielwelle Pop abspielen' }).click();
      await page.getByRole('tab', { name: 'Verlauf' }).click();
      await page.getByRole('button', { name: 'Songverlauf', exact: true }).click();
      await page.getByRole('button', { name: /^Abspielen: Beispiel-Interpret/ }).focus();
    },
  },
  {
    name: 'tv: liked songs',
    favorites: ['s1'],
    path: '/?simulate=tv',
    viewport: { width: 960, height: 540 },
    narrow: false,
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Beispielwelle Pop abspielen' }).click();
      await page.getByRole('button', { name: /als Lieblingssong markieren/ }).click();
      await page.getByRole('button', { name: 'Lieblingssongs' }).click();
      await expect(page.getByRole('list', { name: 'Lieblingssongs' })).toBeVisible();
    },
  },
  {
    name: 'song search dialog',
    favorites: ['s1'],
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Beispielwelle Pop abspielen' }).click();
      await page.getByRole('tab', { name: 'Verlauf' }).click();
      await page.getByRole('button', { name: 'Songverlauf', exact: true }).click();
      await page.getByRole('button', { name: /Beispieltitel suchen/ }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
    },
  },
  {
    name: 'equalizer with name error',
    prepare: async (page) => {
      await page.getByRole('tab', { name: 'Equalizer' }).click();
      await page.getByLabel('Voreinstellung', { exact: true }).selectOption({ label: 'Rock' });
      await page.getByRole('button', { name: 'Speichern' }).click();
    },
  },
  {
    name: 'update notice',
    prepare: async (page) => {
      await page.evaluate(() => localStorage.setItem('sysradio:fake-update', '9.9.9'));
      await page.getByRole('tab', { name: 'Einstellungen' }).click();
      await page.getByRole('button', { name: 'Nach Updates suchen' }).click();
      await expect(page.getByText('Version 9.9.9 ist verfügbar.').first()).toBeVisible();
    },
  },
  {
    name: 'phone: favourites, playing',
    favorites: ['s1', 's2', 's7'],
    path: '/?simulate=phone',
    viewport: { width: 412, height: 915 },
    prepare: async (page) => {
      await page
        .getByRole('button', { name: /abspielen$/ })
        .first()
        .click();
      await expect(page.getByText('Beispiel-Interpret – Beispieltitel')).toBeVisible();
    },
  },
  {
    name: 'phone: narrow, sleep timer in reach',
    favorites: ['s1', 's2'],
    path: '/?simulate=phone',
    viewport: { width: 320, height: 640 },
    prepare: async (page) => {
      await page
        .getByRole('button', { name: /abspielen$/ })
        .first()
        .click();
      await page.getByRole('button', { name: 'Schlaf-Timer' }).click();
      await expect(page.getByRole('radio', { name: '30 Minuten' })).toBeVisible();
    },
  },
  {
    name: 'wide window: sleeve card and list, playing, sleep timer running',
    favorites: ['s1', 's2', 's7'],
    viewport: { width: 1100, height: 700 },
    narrow: false,
    prepare: async (page) => {
      await page
        .getByRole('button', { name: /abspielen$/ })
        .first()
        .click();
      await expect(page.getByText('Beispiel-Interpret – Beispieltitel')).toBeVisible();
      await page.getByRole('button', { name: 'Schlaf-Timer' }).click();
      await page.getByRole('radio', { name: '30 Minuten' }).click();
      await expect(page.getByRole('button', { name: /^Schlaf-Timer: stoppt in/ })).toBeVisible();
    },
  },
  {
    name: 'wide window: sleeve card without a station (neutral)',
    viewport: { width: 1100, height: 700 },
    narrow: false,
    prepare: async () => {},
  },
  {
    name: 'narrow window: sleeve on top, long title, sleep timer running',
    favorites: ['s1', 's2'],
    viewport: { width: 412, height: 800 },
    prepare: async (page) => {
      await page.evaluate(() =>
        localStorage.setItem(
          'sysradio:fake-title',
          JSON.stringify('Ein sehr langer Titel '.repeat(9)),
        ),
      );
      await page.getByRole('button', { name: 'Testfunk Rock abspielen' }).click();
      await expect(
        page.getByRole('region', { name: 'Player' }).getByText(/^Ein sehr/),
      ).toBeVisible();
      await page.getByRole('button', { name: 'Schlaf-Timer' }).click();
      await page.getByRole('radio', { name: '15 Minuten' }).click();
    },
  },
  {
    name: 'phone: settings',
    path: '/?simulate=phone',
    viewport: { width: 412, height: 915 },
    prepare: async (page) => {
      await page.getByRole('tab', { name: 'Einstellungen' }).click();
    },
  },
  {
    name: 'tv: favourites, playing',
    favorites: ['s1', 's2', 's7'],
    path: '/?simulate=tv',
    viewport: { width: 960, height: 540 },
    narrow: false,
    prepare: async (page) => {
      await page
        .getByRole('button', { name: /abspielen$/ })
        .first()
        .click();
      await expect(page.getByText('Beispiel-Interpret – Beispieltitel')).toBeVisible();
    },
  },
  {
    name: 'tv: cover shelf, a tile focused',
    favorites: ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'],
    path: '/?simulate=tv',
    viewport: { width: 960, height: 540 },
    narrow: false,
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Testfunk Rock abspielen' }).focus();
      await page.keyboard.press('Enter');
      await expect(page.getByText('Beispiel-Interpret – Beispieltitel')).toBeVisible();
      await page.getByRole('button', { name: 'Alpenradio Musterberg abspielen' }).focus();
    },
  },
  {
    name: 'tv: cover shelf, action mode',
    favorites: ['s1', 's2', 's3'],
    path: '/?simulate=tv',
    viewport: { width: 960, height: 540 },
    narrow: false,
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Testfunk Rock abspielen' }).focus();
      await page.keyboard.press('ContextMenu');
      await expect(page.getByRole('toolbar', { name: 'Aktionen für Testfunk Rock' })).toBeVisible();
    },
  },
  {
    name: 'tv: settings',
    path: '/?simulate=tv',
    viewport: { width: 960, height: 540 },
    narrow: false,
    prepare: async (page) => {
      await page.getByRole('tab', { name: 'Einstellungen' }).click();
    },
  },
  {
    name: 'tv: search, a result focused with the remote',
    favorites: ['s1'],
    path: '/?simulate=tv',
    viewport: { width: 960, height: 540 },
    narrow: false,
    prepare: async (page) => {
      await page.getByRole('tab', { name: 'Suchen' }).click();
      await page.getByRole('searchbox').fill('Nachrichten');
      await page.keyboard.press('Enter');
      await page.getByRole('button', { name: 'Nachrichten Probe 24 abspielen' }).focus();
      await page.keyboard.press('ArrowRight');
      await expect(
        page.getByRole('button', { name: 'Nachrichten Probe 24 zu Favoriten hinzufügen' }),
      ).toBeFocused();
    },
  },
  {
    name: 'tv: quit button in the top bar, focused with the remote',
    favorites: ['s1'],
    path: '/?simulate=tv',
    viewport: { width: 960, height: 540 },
    narrow: false,
    prepare: async (page) => {
      await page.getByRole('tab', { name: 'Einstellungen' }).focus();
      await page.keyboard.press('ArrowRight');
      await expect(page.getByRole('button', { name: 'SysRadio beenden' })).toBeFocused();
      await page.keyboard.press('ArrowLeft');
      await expect(page.getByRole('tab', { name: 'Einstellungen' })).toBeFocused();
      await page.keyboard.press('ArrowRight');
    },
  },
  {
    name: 'tv: stage',
    favorites: ['s1', 's2'],
    path: '/?simulate=tv',
    viewport: { width: 960, height: 540 },
    narrow: false,
    prepare: async (page) => {
      await page.clock.install();
      await page
        .getByRole('button', { name: /abspielen$/ })
        .first()
        .click();
      await expect(page.getByText('Beispiel-Interpret – Beispieltitel')).toBeVisible();
      await page.clock.fastForward('05:01');
      await expect(page.getByRole('dialog', { name: 'Bühne' })).toBeVisible();
      await page.waitForTimeout(1200); // past the fade-in, so the contrast is the final one
    },
  },
  {
    name: 'tv: stage favorites',
    favorites: ['s1', 's2', 's4', 's7'],
    path: '/?simulate=tv',
    viewport: { width: 960, height: 540 },
    narrow: false,
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Bühne öffnen' }).click();
      await page.keyboard.press('ArrowDown');
      await expect(page.getByRole('dialog').getByRole('list', { name: 'Favoriten' })).toBeVisible();
      await page.keyboard.press('ArrowLeft');
      await expect(page.getByRole('button', { name: /Electro Sample/ })).toBeFocused();
      await page.waitForTimeout(500);
    },
  },
  {
    name: 'stage, playing (desktop)',
    favorites: ['s1'],
    viewport: { width: 1100, height: 700 },
    narrow: false,
    prepare: async (page) => {
      await page
        .getByRole('button', { name: /abspielen$/ })
        .first()
        .click();
      await expect(page.getByText('Beispiel-Interpret – Beispieltitel')).toBeVisible();
      await page.getByRole('button', { name: 'Bühne öffnen' }).click();
      await expect(page.getByRole('dialog', { name: 'Bühne' })).toBeVisible();
      await page.waitForTimeout(1200);
    },
  },
  {
    name: 'stage, stopped (phone)',
    favorites: ['s1'],
    path: '/?simulate=phone',
    viewport: { width: 320, height: 640 },
    narrow: false,
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Bühne öffnen' }).click();
      await expect(page.getByRole('dialog', { name: 'Bühne' })).toBeVisible();
      await expect(page.getByText('Gestoppt')).toBeVisible();
      await page.waitForTimeout(1200);
    },
  },
  {
    name: 'wayland: shortcut editor without the system-wide column',
    path: '/?simulate=wayland',
    prepare: async (page) => {
      await page.getByRole('tab', { name: 'Einstellungen' }).click();
      await page.getByRole('heading', { name: 'Tastenkürzel' }).scrollIntoViewIfNeeded();
    },
  },
  {
    name: 'store: settings without update controls',
    path: '/?simulate=store',
    viewport: { width: 960, height: 540 },
    narrow: false,
    prepare: async (page) => {
      await page.getByRole('tab', { name: 'Einstellungen' }).click();
      await expect(page.getByText(/Updates kommen über den App-Store/)).toBeVisible();
    },
  },
  {
    name: 'notify: update bar without installing',
    path: '/?simulate=notify',
    prepare: async (page) => {
      await page.evaluate(() => localStorage.setItem('sysradio:fake-update', '9.9.9'));
      await page.getByRole('tab', { name: 'Einstellungen' }).click();
      await page.getByRole('button', { name: 'Nach Updates suchen' }).click();
      await expect(page.getByText('Version 9.9.9 ist da.')).toBeVisible();
    },
  },
  {
    name: 'settings, recording a shortcut',
    prepare: async (page) => {
      await page.getByRole('tab', { name: 'Einstellungen' }).click();
      await page.getByRole('button', { name: /^Lauter, Systemweit/ }).click();
    },
  },
];

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test.use({ locale: 'de-DE' });

for (const scheme of ['light', 'dark'] as const) {
  for (const view of VIEWS)
    test(`accessible: ${view.name} (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      if (view.viewport) await page.setViewportSize(view.viewport);
      await open(page, view.favorites, {}, view.path);
      await view.prepare(page);
      const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
      expect(
        results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`),
      ).toEqual([]);
      // No sideways scrolling at the narrowest window width.
      if (view.narrow === false) return;
      await page.setViewportSize({ width: 320, height: 600 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        320,
      );
    });

  test(`accessible: holiday mode, hero with a running scene (${scheme})`, async ({
    page,
    context,
  }) => {
    await context.clock.install({ time: new Date(2026, 11, 20, 12, 0) });
    await page.emulateMedia({ colorScheme: scheme });
    await open(page, ['s1'], { festive: 'auto' });
    await page.getByRole('button', { name: /abspielen$/ }).click();
    await expect(page.getByText('Beispiel-Interpret – Beispieltitel')).toBeVisible();
    for (const width of [400, 320]) {
      await page.setViewportSize({ width, height: 640 });
      await expect(page.getByTestId('festive')).toBeVisible();
      await expect(page.getByTestId('winter-scene')).toBeVisible();
      await startScene(page, 'sneeze', 2.4);
      const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
      expect(
        results.violations.map(
          (v) => `${width}: ${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`,
        ),
      ).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
    }
  });

  test(`accessible: settings with holiday mode on (${scheme})`, async ({ page, context }) => {
    await context.clock.install({ time: new Date(2026, 11, 20, 12, 0) });
    await page.emulateMedia({ colorScheme: scheme });
    await open(page, ['s1'], { festive: 'auto' });
    await page.getByRole('tab', { name: 'Einstellungen' }).click();
    await expect(page.getByRole('switch', { name: 'Weihnachtsmodus' })).toBeChecked();
    for (const width of [400, 320]) {
      await page.setViewportSize({ width, height: 640 });
      const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
      expect(
        results.violations.map(
          (v) => `${width}: ${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`,
        ),
      ).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
    }
    // Every switch row is at least 44 px tall.
    for (const row of await page.locator('.toggle').all())
      expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  });

  test(`accessible: floating player with holiday mode (${scheme})`, async ({ page, context }) => {
    await context.clock.install({ time: new Date(2026, 11, 20, 12, 0) });
    await page.emulateMedia({ colorScheme: scheme });
    await open(page, ['s1'], { festive: 'auto' });
    const mini = await context.newPage();
    await mini.emulateMedia({ colorScheme: scheme });
    await mini.goto('/mini.html');
    await page.getByRole('button', { name: /abspielen$/ }).click();
    await expect(mini.getByText('Beispiel-Interpret – Beispieltitel')).toBeVisible();
    for (const size of [
      { width: 380, height: 72 },
      { width: 420, height: 260 },
    ]) {
      await mini.setViewportSize(size);
      await expect(mini.getByTestId('festive')).toBeVisible();
      if (size.height > 200) await expect(mini.getByTestId('winter-scene')).toBeVisible();
      const results = await new AxeBuilder({ page: mini }).withTags(AXE_TAGS).analyze();
      expect(
        results.violations.map(
          (v) => `${size.width}: ${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`,
        ),
      ).toEqual([]);
    }
  });

  test(`accessible: floating player (${scheme})`, async ({ page, context }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page, ['s1']);
    const mini = await context.newPage();
    await mini.emulateMedia({ colorScheme: scheme });
    await mini.goto('/mini.html');
    await page.getByRole('button', { name: /abspielen$/ }).click();
    await expect(mini.getByText('Beispiel-Interpret – Beispieltitel')).toBeVisible();
    for (const size of [
      { width: 220, height: 72 },
      { width: 380, height: 104 },
      { width: 420, height: 200 },
    ]) {
      await mini.setViewportSize(size);
      const results = await new AxeBuilder({ page: mini }).withTags(AXE_TAGS).analyze();
      expect(
        results.violations.map(
          (v) => `${size.width}: ${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`,
        ),
      ).toEqual([]);
    }
  });
}

for (const scheme of ['light', 'dark'] as const)
  test(`accessible: WebView too old (${scheme})`, async ({ browser }) => {
    const context = await browser.newContext({
      locale: 'de-DE',
      colorScheme: scheme,
      userAgent:
        'Mozilla/5.0 (Linux; Android 9; AFTKA Build/PS7633; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/98.0.4758.101 Mobile Safari/537.36',
    });
    const page = await context.newPage();
    await open(page);
    await expect(page.getByRole('button', { name: 'Trotzdem öffnen' })).toBeFocused();
    const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    expect(
      results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`),
    ).toEqual([]);
    await page.setViewportSize({ width: 320, height: 600 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
    await context.close();
  });
