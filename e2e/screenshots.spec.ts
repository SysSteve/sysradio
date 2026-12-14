import { test } from '@playwright/test';
import { SCENES } from '../src/lib/winter-scenes';
import { SCENE_IDS } from '../src/lib/winter-schedule';
import { open, startScene } from './helpers';

/**
 * Screenshots of every view at the narrowest, a phone, a medium and the default desktop window
 * size, light and dark, plus the floating player in three sizes, for a look before finishing a change:
 * `pnpm screens` → test-results/screens/.
 */
const SIZES = [
  { width: 320, height: 600 },
  { width: 412, height: 860 },
  { width: 720, height: 680 },
  { width: 1100, height: 700 },
];

/** A fixed day in the holiday season, so the decorations (and the Christmas pick) show. */
const FESTIVE_DAY = new Date(2026, 11, 20, 12, 0);

test.use({ locale: 'de-DE' });

for (const scheme of ['light', 'dark'] as const) {
  for (const size of SIZES)
    test(`screens ${scheme} ${size.width}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize(size);
      const shot = (name: string) =>
        page.screenshot({ path: `test-results/screens/${name}-${scheme}-${size.width}.png` });
      await page.clock.install({ time: FESTIVE_DAY });
      await open(page, [], { festive: 'auto' });
      await page.getByRole('heading', { name: 'Beliebt in Deutschland' }).waitFor();
      await page.getByText('Filter', { exact: true }).click();
      await shot('search');
      for (const name of [
        'Beispielwelle Pop',
        'Testfunk Rock',
        'Electro Sample FM mit einem sehr langen Sendernamen',
      ])
        await page.getByRole('button', { name: `${name} zu Favoriten hinzufügen` }).click();
      await page.getByRole('tab', { name: 'Favoriten' }).click();
      await page.getByRole('button', { name: 'Testfunk Rock abspielen' }).click();
      await page.getByText('Beispiel-Interpret – Beispieltitel').waitFor();
      await page.waitForTimeout(600);
      await shot('favorites-playing');
      await page.getByRole('button', { name: 'Bühne öffnen' }).click();
      await page.getByTestId('stage').waitFor();
      await page.waitForTimeout(1500);
      await shot('stage');
      await page.keyboard.press('Escape');
      await page.getByTestId('stage').waitFor({ state: 'detached' });
      await page.getByRole('tab', { name: 'Equalizer' }).click();
      await page.getByLabel('Voreinstellung', { exact: true }).selectOption({ label: 'Rock' });
      await shot('equalizer');
      await page.getByRole('tab', { name: 'Einstellungen' }).click();
      await shot('settings-top');
      await page.getByRole('heading', { name: 'Tastenkürzel' }).scrollIntoViewIfNeeded();
      await shot('settings');
    });

  test(`screens ${scheme} floating player`, async ({ page, context }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.clock.install({ time: FESTIVE_DAY });
    await open(page, ['s1', 's2'], { festive: 'auto' });
    const mini = await context.newPage();
    await mini.emulateMedia({ colorScheme: scheme });
    await mini.goto('/mini.html');
    await page.getByRole('button', { name: 'Beispielwelle Pop abspielen' }).click();
    await mini.getByText('Beispiel-Interpret – Beispieltitel').waitFor();
    for (const size of [
      { width: 240, height: 72 },
      { width: 380, height: 104 },
      { width: 520, height: 104 },
      { width: 420, height: 200 },
      { width: 420, height: 260 },
    ]) {
      await mini.setViewportSize(size);
      await mini.waitForTimeout(500);
      // In a tall window a scene runs: catch the penguin with its map.
      if (size.height >= 230) {
        await startScene(mini, 'penguin', 4.3);
        await mini.screenshot({
          path: `test-results/screens/mini-scene-${scheme}-${size.width}x${size.height}.png`,
        });
        await mini.waitForTimeout(0);
      }
      await mini.screenshot({
        path: `test-results/screens/mini-${scheme}-${size.width}x${size.height}.png`,
      });
    }
  });
}

// Crisp frames for the winter scenes (they are small and meant to be looked at closely).
test.describe('winter', () => {
  test.use({ deviceScaleFactor: 3 });
  for (const scheme of ['light', 'dark'] as const) {
    // The funniest moment of every winter scene, frozen with the clock, plus a contact sheet.
    for (const size of SIZES)
      test(`winter scenes ${scheme} ${size.width}`, async ({ page, context }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(size);
        await page.clock.install({ time: FESTIVE_DAY });
        await open(page, ['s1'], { festive: 'auto' });
        await page.getByRole('button', { name: 'Beispielwelle Pop abspielen' }).click();
        await page.getByText('Beispiel-Interpret – Beispieltitel').waitFor();
        await page.clock.pauseAt(new Date(2026, 11, 20, 12, 0, 12));
        const hero = page.getByRole('region', { name: 'Player' });
        const shots: { name: string; data: Buffer }[] = [];
        const dir = 'test-results/screens/winter';
        shots.push({
          name: 'quiet',
          data: await hero.screenshot({ path: `${dir}/quiet-${scheme}-${size.width}.png` }),
        });
        for (const id of SCENE_IDS)
          for (const [i, at] of SCENES[id].peaks(size.width).entries()) {
            await startScene(page, id, at);
            shots.push({
              name: `${id}${i || ''}`,
              data: await hero.screenshot({
                path: `${dir}/${id}${i || ''}-${scheme}-${size.width}.png`,
              }),
            });
          }
        // Contact sheet of the lower strip (where the scenes happen), enlarged.
        const sheet = await context.newPage();
        const cols = size.width > 400 ? 1 : 2;
        const zoom = size.width > 400 ? 1.6 : 2.4;
        await sheet.setViewportSize({
          width: Math.round(size.width * zoom * cols + 24),
          height: 600,
        });
        await sheet.setContent(
          `<body style="margin:8px;background:#111;color:#ddd;font:12px sans-serif;display:grid;grid-template-columns:repeat(${cols},1fr);gap:8px">${shots
            .map(
              (s) =>
                `<figure style="margin:0"><div style="overflow:hidden;height:${Math.round(100 * zoom)}px;position:relative"><img style="position:absolute;bottom:0;width:${Math.round(size.width * zoom)}px" src="data:image/png;base64,${s.data.toString('base64')}"></div>${s.name}</figure>`,
            )
            .join('')}</body>`,
        );
        await sheet.screenshot({
          path: `${dir}/sheet-${scheme}-${size.width}.png`,
          fullPage: true,
        });
      });
  }
});

// TV: the sleeve band and the cover shelf at the TV web view's size (960 x 540 CSS px).
test.describe('tv', () => {
  test.use({ viewport: { width: 960, height: 540 } });
  for (const scheme of ['light', 'dark'] as const)
    test(`screens ${scheme} tv shelf`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      const shot = (name: string) =>
        page.screenshot({ path: `test-results/screens/tv-${name}-${scheme}.png` });
      await open(
        page,
        ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'],
        { lastStationId: 's2' },
        '/?simulate=tv',
      );
      await page.getByRole('list', { name: 'Favoriten' }).waitFor();
      await page.waitForTimeout(600);
      await shot('idle');
      await page.getByRole('button', { name: 'Abspielen', exact: true }).focus();
      await page.keyboard.press('Enter');
      await page.getByText('Beispiel-Interpret – Beispieltitel').waitFor();
      await page.waitForTimeout(300);
      await page.getByRole('button', { name: 'Alpenradio Musterberg abspielen' }).focus();
      await shot('playing-shelf-focused');
      await page.getByRole('button', { name: 'Testfunk Rock abspielen' }).focus();
      await page.keyboard.press('ContextMenu');
      await page.waitForTimeout(200);
      await shot('action-mode');
      await page.keyboard.press('Escape');
      await page
        .getByRole('button', {
          name: 'Electro Sample FM mit einem sehr langen Sendernamen abspielen',
        })
        .focus();
      await shot('second-row');
    });
});

test.describe('tv locales', () => {
  test.use({ viewport: { width: 960, height: 540 } });
  for (const language of ['es', 'fr', 'tr'])
    test(`screens tv band ${language}`, async ({ page }) => {
      await open(page, ['s1', 's2'], { lastStationId: 's2', language }, '/?simulate=tv');
      await page.locator('.pill.main').click();
      await page.getByText('Beispiel-Interpret – Beispieltitel').waitFor();
      await page.screenshot({ path: `test-results/screens/tv-band-${language}.png` });
    });
});

// Song history and liked songs: phone widths and the TV, with several days, logos and a 200 character title.
test.describe('song lists', () => {
  const day = (daysAgo: number, hour: number, minute: number) => {
    const date = new Date();
    date.setDate(date.getDate() - daysAgo);
    date.setHours(hour, minute, 0, 0);
    return date.getTime();
  };
  const entries = () => [
    ['Die Lichtungen – Wenn der Abend kommt', 'Testfunk Rock', 's2', 0, 21, 42],
    ['Kalt & Klar – Nordwand', 'Testfunk Rock', 's2', 0, 21, 38],
    ['Quartett Halbton – Blau in Grün', 'Jazzkeller Demo', 's4', 0, 19, 5],
    ['Ana Ríos – Café de la mañana', 'Radio Ejemplo Quito', 's9', 0, 7, 12],
    ['Orchester am Fluss – Nocturne Nr. 2', 'Klassik Muster', 's6', 1, 23, 10],
    [
      'Ä'.repeat(90) + ' – ' + 'Lang'.repeat(25),
      'Electro Sample FM mit einem sehr langen Sendernamen',
      's7',
      1,
      18,
      3,
    ],
    ['Älterer Titel – Vorletzte Woche', 'Beispielwelle Pop', 's1', 9, 12, 30],
  ];
  const sizes = [
    { name: 'phone-412', width: 412, height: 1100, path: '/?simulate=phone' },
    { name: 'phone-320', width: 320, height: 1100, path: '/?simulate=phone' },
    { name: 'tv', width: 960, height: 540, path: '/?simulate=tv' },
  ];
  for (const scheme of ['light', 'dark'] as const)
    for (const size of sizes)
      test(`screens ${scheme} song lists ${size.name}`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize({ width: size.width, height: size.height });
        await open(page, ['s1', 's2'], { lastStationId: 's2' }, size.path);
        const songs = entries().map(([title, station, id, ago, h, m]) => ({
          title,
          station,
          stationId: id,
          // s4 is a sample station without a logo (like the real ones), so it has no favicon.
          ...(id === 's4' ? {} : { favicon: `sample-logos/${id}.png` }),
          heardAt: day(ago as number, h as number, m as number),
        }));
        await page.evaluate(
          ({ list }) => {
            localStorage.setItem('sysradio:songHistory', JSON.stringify(list));
            localStorage.setItem('sysradio:likedSongs', JSON.stringify([list[1], list[4]]));
          },
          { list: songs },
        );
        await page.reload();
        await page.locator('.pill.main').click();
        await page.getByText('Beispiel-Interpret – Beispieltitel').first().waitFor();
        await page.waitForTimeout(400);
        const shot = (name: string) =>
          page.screenshot({
            path: `test-results/screens/songs-${name}-${scheme}-${size.name}.png`,
          });
        await page.getByRole('tab', { name: 'Verlauf' }).click();
        await page.getByRole('button', { name: 'Songverlauf', exact: true }).click();
        await page.waitForTimeout(300);
        await shot('history');
        // A keypress first: focus set by a script only shows the ring after keyboard input.
        await page.keyboard.press('Shift');
        await page.getByRole('button', { name: /^Abspielen: Kalt/ }).focus();
        await shot('history-focus');
        await page.getByRole('tab', { name: 'Favoriten' }).click();
        await page.getByRole('button', { name: 'Lieblingssongs' }).click();
        await page.waitForTimeout(300);
        await shot('liked');
      });
});
