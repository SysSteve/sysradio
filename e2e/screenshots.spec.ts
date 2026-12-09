import { test } from '@playwright/test';
import { SCENES } from '../src/lib/winter-scenes';
import { SCENE_IDS } from '../src/lib/winter-schedule';
import { open, startScene } from './helpers';

/**
 * Screenshots of every view at the narrowest, the default and a wide window size, light and
 * dark, plus the floating player in three sizes, for a look before finishing a change:
 * `pnpm screens` → test-results/screens/.
 */
const SIZES = [
  { width: 320, height: 600 },
  { width: 400, height: 680 },
  { width: 720, height: 680 },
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
