import { expect, test, type Page } from '@playwright/test';
import { open, startScene } from './helpers';

test.use({ locale: 'de-DE' });

const names = (page: import('@playwright/test').Page) =>
  page.getByRole('list', { name: 'Favoriten' }).locator('.name').allTextContents();

test('first start: search, add a favourite, play it', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('tab', { name: 'Suchen' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: 'Beliebt in Deutschland' })).toBeVisible();
  await page.getByRole('button', { name: 'Beispielwelle Pop zu Favoriten hinzufügen' }).click();
  await page.getByRole('tab', { name: 'Favoriten' }).click();
  await page.getByRole('button', { name: 'Beispielwelle Pop abspielen' }).click();
  const player = page.getByRole('region', { name: 'Player' });
  await expect(player.getByRole('heading', { name: 'Beispielwelle Pop' })).toBeVisible();
  await expect(player.getByText('Beispiel-Interpret – Beispieltitel')).toBeVisible();
  await expect(player.getByRole('button', { name: 'Stopp' })).toBeVisible();
  await player.getByRole('button', { name: 'Stopp' }).click();
  await expect(player.getByRole('button', { name: 'Abspielen' })).toBeVisible();
  await page.getByRole('tab', { name: 'Verlauf' }).click();
  await expect(page.getByRole('button', { name: 'Beispielwelle Pop abspielen' })).toBeVisible();
});

test('search: region Latin America, genre, language and sort order', async ({ page }) => {
  await open(page);
  await page.getByText('Filter', { exact: true }).click();
  await page.getByLabel('Land oder Region').selectOption({ label: 'Lateinamerika' });
  await expect(page.getByRole('heading', { name: 'Beliebt in Lateinamerika' })).toBeVisible();
  await expect(page.getByRole('button', { name: /abspielen$/ })).toHaveCount(2);
  await expect(
    page.getByLabel('Land oder Region').locator('option', { hasText: 'Ecuador (320)' }),
  ).toHaveCount(1);
  await page.getByLabel('Sortierung').selectOption({ label: 'Name (A–Z)' });
  await expect(page.locator('.list .name').first()).toHaveText('Estéreo Muestra Bogotá');
  await page.getByLabel('Sprache').selectOption({ label: 'Spanisch (5.350)' });
  await expect(page.getByText('Filter (3 aktiv)')).toBeVisible();
  await page.getByRole('button', { name: 'Filter zurücksetzen' }).click();
  await page.getByRole('button', { name: 'Klassik', exact: true }).click();
  await expect(page.getByRole('button', { name: /abspielen$/ })).toHaveCount(0);
  await expect(page.getByText('Keine Sender gefunden', { exact: false })).toBeVisible();
});

test('favourites: drag and drop, arrow buttons, undo, kept after restart', async ({ page }) => {
  await open(page, ['s1', 's2', 's3']);
  await expect
    .poll(() => names(page))
    .toEqual(['Beispielwelle Pop', 'Testfunk Rock', 'Alpenradio Musterberg']);
  // Drag the first station below the last one.
  const grip = page.getByRole('button', { name: /^Beispielwelle Pop verschieben/ });
  const target = page.locator('.list > li').nth(2);
  const from = (await grip.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + 40, to.y + to.height - 5, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(() => names(page))
    .toEqual(['Testfunk Rock', 'Alpenradio Musterberg', 'Beispielwelle Pop']);
  await expect(page.getByText('Beispielwelle Pop ist jetzt auf Platz 3.')).toBeAttached();
  // Keyboard on the handle.
  await page.getByRole('button', { name: /^Beispielwelle Pop verschieben/ }).focus();
  await page.keyboard.press('ArrowUp');
  await expect
    .poll(() => names(page))
    .toEqual(['Testfunk Rock', 'Beispielwelle Pop', 'Alpenradio Musterberg']);
  await page.getByRole('button', { name: 'Testfunk Rock aus Favoriten entfernen' }).click();
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await page.reload();
  await expect
    .poll(() => names(page))
    .toEqual(['Testfunk Rock', 'Beispielwelle Pop', 'Alpenradio Musterberg']);
});

test('own station by address: errors at the field, then saved and editable', async ({ page }) => {
  await open(page, ['s1']);
  await page.getByRole('button', { name: 'Sender per Adresse hinzufügen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Sender per Adresse hinzufügen' });
  const url = dialog.getByLabel('Stream-Adresse');
  await url.fill('kein link');
  await dialog.getByRole('button', { name: 'Prüfen und speichern' }).click();
  await expect(url).toHaveAttribute('aria-invalid', 'true');
  await expect(
    dialog.getByText('Bitte gib eine vollständige Adresse ein', { exact: false }),
  ).toBeVisible();
  await expect(url).toHaveValue('kein link');
  await url.fill('https://radio.example/live.mp3');
  await dialog.getByRole('button', { name: 'Prüfen und speichern' }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByText('Stream radio.example wurde zu deinen Favoriten hinzugefügt.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Stream radio.example bearbeiten' }).click();
  const edit = page.getByRole('dialog', { name: 'Sender bearbeiten' });
  await edit.getByLabel('Name').fill('Mein Lieblingssender');
  await edit.getByRole('button', { name: 'Prüfen und speichern' }).click();
  await expect.poll(() => names(page)).toEqual(['Beispielwelle Pop', 'Mein Lieblingssender']);
});

test('equalizer: presets, own preset, saved', async ({ page }) => {
  await open(page);
  await page.getByRole('tab', { name: 'Equalizer' }).click();
  await page.getByLabel('Voreinstellung', { exact: true }).selectOption({ label: 'Rock' });
  await expect(page.getByRole('switch', { name: /Equalizer einschalten/ })).toBeChecked();
  await expect(page.getByRole('slider', { name: '32 Hz' })).toHaveAttribute(
    'aria-valuetext',
    '+5 dB',
  );
  await page.getByRole('slider', { name: '1 kHz' }).fill('4');
  await expect(page.getByLabel('Voreinstellung', { exact: true })).toHaveValue('manual');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Bitte gib einen Namen ein.')).toBeVisible();
  await page.getByLabel('Als eigene Voreinstellung speichern').fill('Kopfhörer');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(
    page.getByLabel('Voreinstellung', { exact: true }).locator('option:checked'),
  ).toHaveText('Kopfhörer');
  await page.reload();
  await page.getByRole('tab', { name: 'Equalizer' }).click();
  await expect(page.getByRole('slider', { name: '1 kHz' })).toHaveAttribute(
    'aria-valuetext',
    '+4 dB',
  );
  await page.getByRole('button', { name: '„Kopfhörer“ löschen' }).click();
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(
    page.getByLabel('Voreinstellung', { exact: true }).locator('option', { hasText: 'Kopfhörer' }),
  ).toHaveCount(1);
});

test('shortcuts work after clicking a button and can be reassigned', async ({ page }) => {
  await open(page, ['s1', 's2']);
  const player = page.getByRole('region', { name: 'Player' });
  await page.getByRole('button', { name: 'Beispielwelle Pop abspielen' }).click();
  await expect(player.getByRole('button', { name: 'Stopp' })).toBeVisible();
  // Focus is on a button now: volume, mute and next must still work.
  const volume = player.getByRole('slider', { name: 'Lautstärke' });
  await page.keyboard.press('-');
  await expect(volume).toHaveAttribute('aria-valuetext', '75 %');
  await page.keyboard.press('m');
  await expect(player.getByRole('button', { name: 'Ton einschalten' })).toBeVisible();
  await page.keyboard.press('n');
  await expect(player.getByRole('heading', { name: 'Testfunk Rock' })).toBeVisible();
  await page.locator('main').focus();
  await page.keyboard.press(' ');
  await expect(player.getByRole('button', { name: 'Abspielen' })).toBeVisible();

  await page.getByRole('tab', { name: 'Einstellungen' }).click();
  await page.getByRole('button', { name: /^Stumm schalten, In der App: Kürzel ändern/ }).click();
  await page.keyboard.press('Control+Shift+KeyU');
  await expect(
    page.getByRole('button', {
      name: /^Stumm schalten, In der App: Kürzel ändern \(Strg\+Umschalt\+U\)/,
    }),
  ).toBeVisible();
  // A system-wide shortcut needs a modifier.
  await page.getByRole('button', { name: /^Lauter, Systemweit: Kürzel ändern/ }).click();
  await page.keyboard.press('KeyL');
  await expect(
    page.getByText('Systemweite Kürzel brauchen Strg, Alt oder die Windows-Taste.'),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('main').focus();
  await page.keyboard.press('Control+Shift+KeyU');
  await expect(player.getByRole('button', { name: 'Stumm schalten' })).toBeVisible();
  // Tooltip shows the new shortcut.
  await player.getByRole('button', { name: 'Stumm schalten' }).hover();
  await expect(page.locator('.tooltip')).toContainText('Strg+Umschalt+U');
  await page.keyboard.press('Escape');
  await expect(page.locator('.tooltip')).toHaveCount(0);
});

// Like WKWebView on macOS: a click does not focus a button, and focus() cannot help either.
async function disableButtonFocus(page: Page) {
  await page.evaluate(() => {
    document.addEventListener('mousedown', (e) => e.preventDefault(), true);
    HTMLElement.prototype.focus = () => {};
  });
}

// WKWebView on macOS does not focus a button on click: keys go to body.
for (const scope of ['In der App', 'Systemweit'] as const) {
  test(`recording a shortcut works without focus on the button (${scope})`, async ({ page }) => {
    await open(page);
    await page.getByRole('tab', { name: 'Einstellungen' }).click();
    await disableButtonFocus(page);
    const name = new RegExp(`^Abspielen / Stopp, ${scope}: Kürzel ändern`);
    await page.getByRole('button', { name }).click();
    await expect(page.locator('[data-recording]')).not.toBeFocused();
    await page.keyboard.press(scope === 'Systemweit' ? 'Control+Shift+KeyY' : 'KeyJ');
    await expect(page.locator('[data-recording]')).toHaveCount(0);
    await expect(page.getByRole('button', { name })).toHaveAccessibleName(
      scope === 'Systemweit' ? /\(Strg\+Umschalt\+Y\)/ : /\(J\)/,
    );
  });
}

test('recording does not trigger app actions without focus on the button', async ({ page }) => {
  await open(page, ['s1', 's2']);
  const player = page.getByRole('region', { name: 'Player' });
  await page.getByRole('tab', { name: 'Einstellungen' }).click();
  await disableButtonFocus(page);
  // Space plays or stops in the app; while recording it is only recorded.
  const mute = page.getByRole('button', { name: /^Stumm schalten, In der App: Kürzel ändern/ });
  await mute.click();
  await page.keyboard.press('Space');
  await expect(mute).toHaveAccessibleName(/\(Leertaste\)/);
  await expect(player.getByRole('button', { name: 'Abspielen' })).toBeVisible();
  // Same for a system-wide shortcut: a bare Space is refused and does not play either.
  const global = page.getByRole('button', { name: /^Lauter, Systemweit: Kürzel ändern/ });
  await global.click();
  await page.keyboard.press('Space');
  await expect(
    page.getByText('Systemweite Kürzel brauchen Strg, Alt oder die Windows-Taste.'),
  ).toBeVisible();
  await expect(page.locator('[data-recording]')).toHaveCount(1);
  await expect(player.getByRole('button', { name: 'Abspielen' })).toBeVisible();
});

test('recording a shortcut ends on a click elsewhere', async ({ page }) => {
  await open(page);
  await page.getByRole('tab', { name: 'Einstellungen' }).click();
  await page.getByRole('button', { name: /^Stumm schalten, In der App: Kürzel ändern/ }).click();
  await expect(page.locator('[data-recording]')).toHaveCount(1);
  await page.getByRole('heading', { name: 'Tastenkürzel' }).click();
  await expect(page.locator('[data-recording]')).toHaveCount(0);
});

test('languages: Spanish and French, saved', async ({ page }) => {
  await open(page);
  await page.getByRole('tab', { name: 'Einstellungen' }).click();
  await page.getByLabel('Sprache').selectOption('es');
  await expect(page.getByRole('tab', { name: 'Ajustes' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await page.getByLabel('Idioma').selectOption('fr');
  await expect(page.getByRole('tab', { name: 'Paramètres' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('tab', { name: 'Favoris' })).toBeVisible();
});

test('switching to Turkish persists after reload', async ({ page }) => {
  await open(page);
  await page.getByRole('tab', { name: 'Einstellungen' }).click();
  await page.getByLabel('Sprache').selectOption({ label: 'Türkçe' });
  await expect(page.getByRole('tab', { name: 'Ayarlar' })).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'tr');
  await expect(page.getByRole('tab', { name: 'Favoriler' })).toBeVisible();
});

test('floating player mirrors and controls the main window', async ({ page, context }) => {
  await open(page, ['s1', 's2']);
  const mini = await context.newPage();
  await mini.goto('/mini.html');
  await page.getByRole('button', { name: 'Beispielwelle Pop abspielen' }).click();
  await expect(mini.getByText('Beispielwelle Pop')).toBeVisible();
  await expect(mini.getByText('Beispiel-Interpret – Beispieltitel')).toBeVisible();
  await mini.getByRole('button', { name: 'Stopp' }).click();
  await expect(
    page.getByRole('region', { name: 'Player' }).getByRole('button', { name: 'Abspielen' }),
  ).toBeVisible();
  await mini.getByRole('button', { name: 'Nächster Favorit' }).click();
  await expect(
    page.getByRole('region', { name: 'Player' }).getByRole('heading', { name: 'Testfunk Rock' }),
  ).toBeVisible();
  // Shortcuts work in the floating player too.
  await mini.locator('main').click({ position: { x: 5, y: 5 } });
  await mini.keyboard.press('m');
  await expect(
    page.getByRole('region', { name: 'Player' }).getByRole('button', { name: 'Ton einschalten' }),
  ).toBeVisible();
  // Any size: small and tall layouts without sideways scrolling.
  for (const size of [
    { width: 220, height: 72 },
    { width: 360, height: 104 },
    { width: 420, height: 200 },
  ]) {
    await mini.setViewportSize(size);
    await expect(mini.getByRole('button', { name: /^(Abspielen|Stopp)$/ })).toBeVisible();
    expect(await mini.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      size.width,
    );
  }
});

test('updates: bar on start, close, skip version, manual check, install', async ({ page }) => {
  await open(page, ['s1']);
  await page.evaluate(() => localStorage.setItem('sysradio:fake-update', '9.9.9'));
  await page.reload();
  const bar = page.getByRole('region', { name: 'Update' });
  // Appears on its own a few seconds after start, whatever tab is open.
  await page.getByRole('tab', { name: 'Equalizer' }).click();
  await expect(bar.getByText('Version 9.9.9 ist verfügbar.')).toBeVisible({ timeout: 8000 });
  await bar.getByRole('button', { name: 'Hinweis schließen' }).click();
  await expect(bar).toBeHidden();
  // A skipped version stays quiet after a restart, but a manual check shows it.
  await page.reload();
  await expect(bar).toBeVisible({ timeout: 8000 });
  await bar.getByRole('button', { name: 'Diese Version überspringen' }).click();
  await page.reload();
  await page.waitForTimeout(4500);
  await expect(bar).toBeHidden();
  await page.getByRole('tab', { name: 'Einstellungen' }).click();
  await page.getByRole('button', { name: 'Nach Updates suchen' }).click();
  await bar.getByRole('button', { name: 'Jetzt aktualisieren' }).click();
  await expect(bar.getByText(/Update wird geladen/)).toBeVisible();
  await expect(
    bar.getByText('Update wird installiert, SysRadio startet gleich neu …'),
  ).toBeVisible();
});

test('updates: up to date message', async ({ page }) => {
  await open(page);
  await page.getByRole('tab', { name: 'Einstellungen' }).click();
  await page.getByRole('button', { name: 'Nach Updates suchen' }).click();
  await expect(page.getByText('SysRadio ist auf dem neuesten Stand.')).toBeVisible();
});

test('sleep timer stops playback after the chosen time', async ({ page }) => {
  await page.clock.install();
  await open(page, ['s1']);
  await page.getByRole('button', { name: 'Beispielwelle Pop abspielen' }).click();
  const player = page.getByRole('region', { name: 'Player' });
  await expect(player.getByRole('button', { name: 'Stopp' })).toBeVisible();
  await player.getByRole('button', { name: 'Schlaf-Timer' }).click();
  // Really on top (not clipped by the player): the element at the option's centre is the option.
  for (const name of ['Aus', '15 Minuten', '90 Minuten', '180 Minuten']) {
    const box = (await page.getByRole('radio', { name }).boundingBox())!;
    const hit = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x!, y!)?.closest('label')?.textContent?.trim(),
      [box.x + box.width / 2, box.y + box.height / 2],
    );
    expect(hit, name).toBe(name);
  }
  await page.getByRole('radio', { name: '15 Minuten' }).click();
  await expect(
    player.getByRole('button', { name: 'Schlaf-Timer: stoppt in 15 Min.' }),
  ).toBeVisible();
  await page.clock.fastForward('10:00');
  await expect(
    player.getByRole('button', { name: 'Schlaf-Timer: stoppt in 5 Min.' }),
  ).toBeVisible();
  await page.clock.fastForward('05:10');
  await expect(player.getByRole('button', { name: 'Abspielen' })).toBeVisible();
  await expect(page.getByText('Schlaf-Timer abgelaufen: Wiedergabe gestoppt.')).toBeVisible();
  await expect(player.getByRole('button', { name: 'Schlaf-Timer' })).toBeVisible();
});

test('sleep timer offers up to three hours and counts down above 99 minutes', async ({ page }) => {
  await open(page, ['s1']);
  await page.getByRole('button', { name: 'Schlaf-Timer' }).click();
  await expect(page.getByRole('radio')).toHaveCount(7);
  await page.getByRole('radio', { name: '180 Minuten' }).click();
  await expect(
    page.getByRole('button', { name: 'Schlaf-Timer: stoppt in 180 Min.' }),
  ).toBeVisible();
  await expect(page.locator('.badge')).toHaveText('180');
});

test.describe('holiday mode', () => {
  const AUTO = { festive: 'auto' };
  const player = (page: Page) => page.getByRole('region', { name: 'Player' });
  const scene = (page: Page) => page.getByTestId('winter-scene');
  const sceneId = (page: Page) => scene(page).evaluate((el) => (el as HTMLElement).dataset.scene);

  test('winter scene and snow replace the spectrum, with a tree in a normal window', async ({
    page,
  }) => {
    await page.clock.install({ time: new Date(2026, 11, 20, 12, 0) });
    await open(page, ['s1'], AUTO);
    await expect(player(page).getByTestId('festive')).toBeVisible();
    await expect(player(page).getByTestId('winter-scene')).toBeVisible();
    await expect(player(page).getByTestId('festive-tree')).toBeVisible();
    // Either or: no spectrum while the scene is there.
    await expect(page.getByTestId('spectrum')).toHaveCount(0);
    // Never over the list or the tabs.
    await expect(page.getByRole('list', { name: 'Favoriten' }).getByTestId('festive')).toHaveCount(
      0,
    );
  });

  test('the tree gives way in a very narrow window, scene and snow stay', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.clock.install({ time: new Date(2026, 11, 20, 12, 0) });
    await open(page, ['s1'], AUTO);
    await expect(player(page).getByTestId('festive')).toBeVisible();
    await expect(player(page).getByTestId('winter-scene')).toBeVisible();
    await expect(player(page).getByTestId('festive-tree')).toBeHidden();
  });

  test('outside the season the spectrum shows and nothing festive', async ({ page }) => {
    await page.clock.install({ time: new Date(2027, 1, 15, 12, 0) });
    await open(page, ['s1'], AUTO);
    await expect(player(page).getByRole('heading')).toBeVisible();
    await expect(page.getByTestId('spectrum')).toBeVisible();
    await expect(page.getByTestId('festive')).toHaveCount(0);
    await expect(page.getByTestId('winter-scene')).toHaveCount(0);
    await expect(page.getByTestId('festive-tree')).toHaveCount(0);
  });

  test('the switch toggles by keyboard, brings the spectrum back and is kept', async ({ page }) => {
    await page.clock.install({ time: new Date(2026, 11, 20, 12, 0) });
    await open(page, ['s1'], AUTO);
    await expect(scene(page)).toBeVisible();
    await page.getByRole('tab', { name: 'Einstellungen' }).click();
    const mode = page.getByRole('switch', { name: 'Weihnachtsmodus' });
    await expect(mode).toBeChecked();
    await expect(mode).toHaveAccessibleDescription(/^Vom 1\. Dezember bis 6\. Januar/);
    await mode.focus();
    await page.keyboard.press('Space');
    await expect(mode).not.toBeChecked();
    await expect(scene(page)).toHaveCount(0);
    await expect(page.getByTestId('festive')).toHaveCount(0);
    await expect(page.getByTestId('spectrum')).toBeVisible();
    await page.reload();
    await expect(player(page).getByRole('heading')).toBeVisible();
    await expect(scene(page)).toHaveCount(0);
    await expect(page.getByTestId('spectrum')).toBeVisible();
    await page.getByRole('tab', { name: 'Einstellungen' }).click();
    await expect(page.getByRole('switch', { name: 'Weihnachtsmodus' })).not.toBeChecked();
    await page.getByRole('switch', { name: 'Weihnachtsmodus' }).focus();
    await page.keyboard.press('Space');
    await expect(page.getByRole('switch', { name: 'Weihnachtsmodus' })).toBeChecked();
    await expect(scene(page)).toBeVisible();
    await expect(page.getByTestId('spectrum')).toHaveCount(0);
  });

  test('scenes follow the schedule: first after 20 s, then one at a time, never the same twice', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Math.random = () => 0;
    });
    await page.clock.install({ time: new Date(2026, 11, 20, 12, 0) });
    await open(page, ['s1'], AUTO);
    // Wait for the first frame, which starts the clock of the schedule.
    await expect(scene(page)).toHaveAttribute('data-scene', '');
    await page.clock.fastForward('10');
    expect(await sceneId(page)).toBe('');
    await page.clock.fastForward('11');
    await expect.poll(() => sceneId(page)).toBe('dancer');
    await page.clock.fastForward('00:15');
    await expect.poll(() => sceneId(page)).toBe('');
    await page.clock.fastForward('01:01');
    await expect.poll(() => sceneId(page)).toBe('sneeze');
  });

  test('with reduced motion the landscape stays quiet: no scenes', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => {
      Math.random = () => 0;
    });
    await page.clock.install({ time: new Date(2026, 11, 20, 12, 0) });
    await open(page, ['s1'], AUTO);
    await expect(scene(page)).toBeVisible();
    await page.clock.fastForward('05:00');
    expect(await sceneId(page)).toBeFalsy();
    await startScene(page, 'dancer', 2);
    expect(await sceneId(page)).toBeFalsy();
  });

  test('floating player: snow only in a low window, landscape strip and scenes in a tall one', async ({
    page,
    context,
  }) => {
    await context.addInitScript(() => {
      Math.random = () => 0;
    });
    await context.clock.install({ time: new Date(2026, 11, 20, 12, 0) });
    await open(page, ['s1'], AUTO);
    const mini = await context.newPage();
    await mini.goto('/mini.html');
    await page.getByRole('button', { name: 'Beispielwelle Pop abspielen' }).click();
    await expect(mini.getByText('Beispiel-Interpret – Beispieltitel')).toBeVisible();
    // A low window gets snow only: a landscape would sit behind the controls.
    await mini.setViewportSize({ width: 380, height: 72 });
    await expect(mini.getByTestId('festive')).toBeVisible();
    await expect(mini.getByTestId('winter-scene')).toBeHidden();
    await expect(mini.getByTestId('spectrum')).toHaveCount(0);
    await expect(mini.getByTestId('festive-tree')).toHaveCount(0);
    // Too low for scenes: stays quiet even after the first delay.
    await context.clock.fastForward('00:45');
    expect(await sceneId(mini)).toBeFalsy();
    await startScene(mini, 'dancer', 1);
    expect(await sceneId(mini)).toBeFalsy();
    await mini.setViewportSize({ width: 420, height: 260 });
    await expect(mini.getByTestId('winter-scene')).toBeVisible();
    await startScene(mini, 'dancer', 1);
    await expect.poll(() => sceneId(mini)).toBe('dancer');
    // Switched off in the main window: the spectrum is back.
    await page.getByRole('tab', { name: 'Einstellungen' }).click();
    await page.getByRole('switch', { name: 'Weihnachtsmodus' }).uncheck();
    await expect(mini.getByTestId('winter-scene')).toHaveCount(0);
    await expect(mini.getByTestId('spectrum')).toBeVisible();
  });

  test('ends by itself when the season is over in a running app', async ({ page }) => {
    await page.clock.install({ time: new Date(2027, 0, 6, 23, 30) });
    await open(page, ['s1'], AUTO);
    await expect(page.getByTestId('festive')).toBeVisible();
    await page.clock.fastForward('01:30:00');
    await expect(page.getByTestId('festive')).toHaveCount(0);
  });

  test('search offers Christmas first, only in the season', async ({ page }) => {
    await page.clock.install({ time: new Date(2026, 11, 20, 12, 0) });
    await open(page, [], AUTO);
    const chips = page.getByRole('group', { name: 'Schnellauswahl Genre' }).getByRole('button');
    await expect(chips.first()).toHaveText('Weihnachten');
    await expect(chips).toHaveCount(9);
  });

  test('search has no Christmas chip out of season', async ({ page }) => {
    await page.clock.install({ time: new Date(2027, 1, 15, 12, 0) });
    await open(page, [], AUTO);
    await expect(page.getByRole('heading', { name: 'Beliebt in Deutschland' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Weihnachten' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Pop', exact: true })).toBeVisible();
  });
});
