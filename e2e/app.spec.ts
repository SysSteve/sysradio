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

test.describe('layout', () => {
  const player = (page: Page) => page.getByRole('region', { name: 'Player' });

  test('wide window: sleeve card left, list right', async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 700 });
    await open(page, ['s1', 's2', 's3']);
    await page.getByRole('button', { name: 'Testfunk Rock abspielen' }).click();
    await expect(player(page).getByRole('button', { name: 'Stopp' })).toBeVisible();
    const card = (await player(page).boundingBox())!;
    const panel = (await page.locator('#panel').boundingBox())!;
    expect(panel.x).toBeGreaterThanOrEqual(card.x + card.width);
    expect(card.width).toBeGreaterThanOrEqual(340);
    expect(card.width).toBeLessThanOrEqual(380);
    // The card runs down the window, the list sits beside it.
    expect(card.height).toBeGreaterThan(500);
    const list = page.getByRole('list', { name: 'Favoriten' });
    await expect(list).toBeVisible();
    expect(await list.locator(':scope > li').count()).toBe(3);
    // Rows are rows (wider than tall), not tiles.
    const row = (await list.locator(':scope > li').first().boundingBox())!;
    expect(row.width).toBeGreaterThan(row.height * 3);
    // Volume, floating player and pin sit in the card, below the pills.
    const pills = (await player(page).getByRole('button', { name: 'Stopp' }).boundingBox())!;
    for (const name of ['Floating Player', 'Immer im Vordergrund'] as const) {
      const box = (await player(page).getByRole('button', { name }).boundingBox())!;
      expect(box.y, name).toBeGreaterThan(pills.y + pills.height);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      1100,
    );
  });

  test('a window below 760 px has no card: sleeve on top', async ({ page }) => {
    await page.setViewportSize({ width: 700, height: 700 });
    await open(page, ['s1']);
    const card = (await player(page).boundingBox())!;
    const tabs = (await page.getByRole('tablist').boundingBox())!;
    expect(card.width).toBeGreaterThanOrEqual(700 - 1);
    expect(tabs.y).toBeGreaterThanOrEqual(card.y + card.height - 1);
  });

  test('narrow window: sleeve on top, pills in one row', async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 915 });
    await open(page, ['s1', 's2'], {}, '/?simulate=phone');
    await page.getByRole('button', { name: 'Testfunk Rock abspielen' }).click();
    await expect(page.getByText('Beispiel-Interpret – Beispieltitel')).toBeVisible();
    const card = (await player(page).boundingBox())!;
    const tabs = (await page.getByRole('tablist').boundingBox())!;
    expect(tabs.y).toBeGreaterThanOrEqual(card.y + card.height - 1);
    const names = [
      'Stopp',
      'Vorheriger Favorit',
      'Nächster Favorit',
      /^Favorit$/,
      /als Lieblingssong markieren$/,
      'Schlaf-Timer',
      'Bühne öffnen',
    ];
    const centres: number[] = [];
    for (const name of names) {
      const button = player(page).getByRole('button', { name });
      await expect(button, String(name)).toBeVisible();
      const box = (await button.boundingBox())!;
      centres.push(box.y + box.height / 2);
    }
    expect(Math.max(...centres) - Math.min(...centres)).toBeLessThanOrEqual(2);
    await expect(player(page).locator('.pill.main .pill-text')).toBeVisible();
    // Only the main pill carries a text; no sideways scrolling.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      412,
    );
  });

  test('360 px phone: the main pill still carries its text, the pills stand in two groups', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await open(page, ['s1', 's2'], {}, '/?simulate=phone');
    await page.getByRole('button', { name: 'Testfunk Rock abspielen' }).click();
    await expect(page.getByText('Beispiel-Interpret – Beispieltitel')).toBeVisible();
    await expect(player(page).locator('.pill.main .pill-text')).toBeVisible();
    await expect(player(page).locator('.pill.main .pill-text')).toHaveText('Stopp');
    for (const pill of await player(page).locator('.pill').all()) {
      const box = (await pill.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(360);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      360,
    );
  });

  test.describe('stage', () => {
    const stage = (page: Page) => page.getByTestId('stage');
    const pill = (page: Page) => player(page).getByRole('button', { name: 'Bühne öffnen' });
    async function play(page: Page) {
      await open(page, ['s1']);
      await page.getByRole('button', { name: 'Beispielwelle Pop abspielen' }).click();
      await expect(page.getByText('Beispiel-Interpret – Beispieltitel').first()).toBeVisible();
    }

    test('opens from the pill and closes with Escape; the focus returns to the pill', async ({
      page,
    }) => {
      await play(page);
      await pill(page).click();
      await expect(stage(page)).toBeVisible();
      await expect(stage(page)).toHaveAccessibleName('Bühne');
      await expect(stage(page).getByText('Beispiel-Interpret – Beispieltitel')).toBeVisible();
      await expect(stage(page).getByText('Beispielwelle Pop')).toBeVisible();
      await expect(stage(page).getByTestId('stage-clock').locator('time')).toHaveText(
        /^\d\d:\d\d$/,
      );
      await page.keyboard.press('Escape');
      await expect(stage(page)).toHaveCount(0);
      await expect(pill(page)).toBeFocused();
      await expect(player(page).getByRole('button', { name: 'Stopp' })).toBeVisible();
    });

    test('the key that closes it does not act: Space leaves the station playing', async ({
      page,
    }) => {
      await play(page);
      await pill(page).focus();
      await page.keyboard.press('Enter');
      await expect(stage(page)).toBeVisible();
      await page.keyboard.press('Space');
      await expect(stage(page)).toHaveCount(0);
      await expect(player(page).getByRole('button', { name: 'Stopp' })).toBeVisible();
      await expect(pill(page)).toBeFocused();
    });

    test('a click closes it and does not reach what lies beneath', async ({ page }) => {
      await play(page);
      // Where the stop button of the sleeve sits (the sleeve is hidden under the stage).
      const box = (await player(page).getByRole('button', { name: 'Stopp' }).boundingBox())!;
      await pill(page).click();
      await expect(stage(page)).toBeVisible();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect(stage(page)).toHaveCount(0);
      await expect(player(page).getByRole('button', { name: 'Stopp' })).toBeVisible();
    });

    test('without playback it shows the clock and "Gestoppt"', async ({ page }) => {
      await open(page, ['s1']);
      await pill(page).click();
      await expect(stage(page)).toBeVisible();
      await expect(stage(page).getByText('Gestoppt')).toBeVisible();
      await expect(stage(page).getByTestId('stage-clock').locator('time')).toBeVisible();
      await expect(stage(page).getByTestId('stage-wave')).toBeVisible();
      await expect(stage(page).getByText('Live')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(stage(page)).toHaveCount(0);
    });

    test('playback ending while it is open: it stays, says "Gestoppt" and keeps the clock', async ({
      page,
    }) => {
      await page.clock.install();
      await open(page, ['s1']);
      await page.getByRole('button', { name: 'Beispielwelle Pop abspielen' }).click();
      await player(page).getByRole('button', { name: 'Schlaf-Timer' }).click();
      await page.getByRole('radio', { name: '15 Minuten' }).click();
      await page.keyboard.press('Escape');
      await pill(page).click();
      await expect(stage(page).getByText('Live')).toBeVisible();
      // The sleep timer stops the station; the stage has no controls of its own.
      await page.clock.fastForward('15:10');
      await expect(stage(page).getByText('Gestoppt')).toBeVisible();
      await expect(stage(page).getByTestId('stage-clock')).toBeVisible();
    });

    test('phone width: block and clock fit without scrolling', async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      await play(page);
      await pill(page).click();
      await expect(stage(page)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        320,
      );
      const boxes = [];
      for (const sel of ['.block', '.clock-pos']) {
        const box = (await stage(page).locator(sel).boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(320);
        expect(box.y + box.height).toBeLessThanOrEqual(640);
        boxes.push(box);
      }
      // Block above the clock, no overlap.
      expect(boxes[0]!.y + boxes[0]!.height).toBeLessThanOrEqual(boxes[1]!.y + 1);
    });
  });

  for (const [label, title] of [
    ['with spaces', 'Ein sehr langer Titel mit vielen Wörtern '.repeat(6).trim()],
    ['without spaces', 'X'.repeat(200)],
  ] as const)
    test(`320 px: no horizontal scroll with a 200-character title (${label})`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      await open(page, ['s1']);
      await page.evaluate(
        (t) => localStorage.setItem('sysradio:fake-title', JSON.stringify(t)),
        title,
      );
      await page.getByRole('button', { name: 'Beispielwelle Pop abspielen' }).click();
      await expect(page.locator('.player .song-title')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        320,
      );
      // At most two lines, then an ellipsis.
      const box = (await page.locator('.player .song-title').boundingBox())!;
      const lineHeight = await page
        .locator('.player .song-title')
        .evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
      expect(box.height).toBeLessThanOrEqual(lineHeight * 2 + 2);
      const sleeve = (await player(page).boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(sleeve.x + sleeve.width);
    });

  for (const size of [
    { width: 1100, height: 700 },
    { width: 1000, height: 480 },
  ])
    test(`wide holiday card ${size.width}x${size.height}: volume row and retry stay visible above the winter strip`, async ({
      page,
    }) => {
      await page.clock.install({ time: new Date(2026, 11, 20, 12, 0) });
      await page.setViewportSize(size);
      await open(page, ['s1', 's2'], { festive: 'auto' });
      await page.evaluate(() => localStorage.setItem('sysradio:fake-error', 'true'));
      await page.getByRole('button', { name: 'Beispielwelle Pop abspielen' }).click();
      const retry = player(page).getByRole('button', { name: 'Erneut versuchen' });
      for (let i = 0; i < 20 && !(await retry.isVisible()); i++) {
        await page.clock.fastForward(16000);
        await page.waitForTimeout(100);
      }
      await expect(retry).toBeVisible();
      const strip = (await page.locator('.player .winter-strip').boundingBox())!;
      const card = (await player(page).boundingBox())!;
      const inView = async (name: string | RegExp, role: 'button' | 'slider' = 'button') => {
        const box = (await player(page).getByRole(role, { name }).boundingBox())!;
        expect(box, String(name)).toBeTruthy();
        expect(box.y, `${name} below card top`).toBeGreaterThanOrEqual(card.y);
        expect(box.y + box.height, `${name} above the winter strip`).toBeLessThanOrEqual(
          strip.y + 1,
        );
      };
      await inView('Erneut versuchen');
      await inView('Lautstärke', 'slider');
      await inView('Floating Player');
      await inView('Immer im Vordergrund');
      // Nothing is cut off: the card does not need to scroll at these sizes.
      expect(
        await player(page).evaluate((el) => el.scrollHeight - el.clientHeight),
      ).toBeLessThanOrEqual(1);
    });

  test('sleeve takes the logo colour; no logo stays neutral', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await open(page, ['s2', 's4']);
    const sleeve = player(page);
    const neutral = 'rgb(37, 40, 49)';
    await page.getByRole('button', { name: 'Testfunk Rock abspielen' }).click();
    await expect(player(page).getByRole('heading', { name: 'Testfunk Rock' })).toBeVisible();
    await expect(sleeve).not.toHaveCSS('background-color', neutral);
    await page.getByRole('button', { name: 'Jazzkeller Demo abspielen' }).click();
    await expect(player(page).getByRole('heading', { name: 'Jazzkeller Demo' })).toBeVisible();
    await expect(sleeve).toHaveCSS('background-color', neutral);
  });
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
  await expect(page.locator('.timer-text')).toHaveText('180 Min');
});

test.describe('holiday mode', () => {
  const AUTO = { festive: 'auto' };
  const player = (page: Page) => page.getByRole('region', { name: 'Player' });
  const scene = (page: Page) => page.getByTestId('winter-scene');
  const sceneId = (page: Page) => scene(page).evaluate((el) => (el as HTMLElement).dataset.scene);

  test('winter scene and snow sit in the sleeve, with a tree in a normal window', async ({
    page,
  }) => {
    await page.clock.install({ time: new Date(2026, 11, 20, 12, 0) });
    await open(page, ['s1'], AUTO);
    await expect(player(page).getByTestId('festive')).toBeVisible();
    await expect(player(page).getByTestId('winter-scene')).toBeVisible();
    await expect(player(page).getByTestId('festive-tree')).toBeVisible();
    // The player has no spectrum strip any more (it lives in the floating player and on the stage).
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

  test('outside the season nothing festive shows', async ({ page }) => {
    await page.clock.install({ time: new Date(2027, 1, 15, 12, 0) });
    await open(page, ['s1'], AUTO);
    await expect(player(page).getByRole('heading')).toBeVisible();
    await expect(page.getByTestId('festive')).toHaveCount(0);
    await expect(page.getByTestId('winter-scene')).toHaveCount(0);
    await expect(page.getByTestId('festive-tree')).toHaveCount(0);
  });

  test('the switch toggles by keyboard and is kept', async ({ page }) => {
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
    await page.reload();
    await expect(player(page).getByRole('heading')).toBeVisible();
    await expect(scene(page)).toHaveCount(0);
    await page.getByRole('tab', { name: 'Einstellungen' }).click();
    await expect(page.getByRole('switch', { name: 'Weihnachtsmodus' })).not.toBeChecked();
    await page.getByRole('switch', { name: 'Weihnachtsmodus' }).focus();
    await page.keyboard.press('Space');
    await expect(page.getByRole('switch', { name: 'Weihnachtsmodus' })).toBeChecked();
    await expect(scene(page)).toBeVisible();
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

test.describe('tv band and cover shelf', () => {
  test.use({ viewport: { width: 960, height: 540 } });

  const SEVEN = ['s1', 's2', 's3', 's4', 's5', 's6', 's7'];
  const tv = (page: Page, favorites = SEVEN, settings: Record<string, unknown> = {}) =>
    open(page, favorites, settings, '/?simulate=tv');
  const shelf = (page: Page) => page.getByRole('list', { name: 'Favoriten' });
  const tileNames = (page: Page) => shelf(page).locator('.tile .name').allTextContents();
  const focusedName = (page: Page) =>
    page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '');

  test('tv shelf plays with OK and shows the running badge', async ({ page }) => {
    await tv(page);
    const first = shelf(page).getByRole('listitem').first();
    await expect(first).toHaveAttribute('aria-posinset', '1');
    await expect(first).toHaveAttribute('aria-setsize', '7');
    await expect(page.locator(':focus')).toHaveAttribute(
      'aria-label',
      'Beispielwelle Pop abspielen',
    );
    // A short OK plays, the badge names it in words (icon and text, not only a colour).
    await page.keyboard.press('Enter');
    await expect(page.getByText('Beispiel-Interpret – Beispieltitel')).toBeVisible();
    await expect(first.locator('.badge')).toHaveText('läuft');
    await expect(shelf(page).locator('.badge')).toHaveCount(1);
    await expect(page.getByRole('toolbar')).toHaveCount(0);
    // The focus is a frame, not a layout jump: the tile keeps its place.
    const size = async () => {
      const box = (await first.boundingBox())!;
      return { x: box.x, width: box.width, height: box.height };
    };
    const before = await size();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    expect(await size()).toEqual(before);
  });

  test('tv shelf: six columns, the arrows move in two dimensions, up reaches the tabs', async ({
    page,
  }) => {
    await tv(page, ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8']);
    const tiles = shelf(page).locator('.tile');
    const x = async (i: number) => Math.round((await tiles.nth(i).boundingBox())!.x);
    const y = async (i: number) => Math.round((await tiles.nth(i).boundingBox())!.y);
    expect(await y(5)).toBe(await y(0));
    expect(await y(6)).toBeGreaterThan(await y(0));
    expect(await x(6)).toBe(await x(0));
    await page.keyboard.press('ArrowDown');
    await expect(page.locator(':focus')).toHaveAttribute(
      'aria-label',
      /^Electro Sample FM.* abspielen$/,
    );
    await page.keyboard.press('ArrowRight');
    await expect(page.locator(':focus')).toHaveAttribute('aria-label', /^Chillout Platzhalter/);
    // Up from the first row goes to the switch, from any column; one more to the tabs.
    await page.keyboard.press('ArrowUp');
    await expect(page.locator(':focus')).toHaveAttribute('aria-label', 'Testfunk Rock abspielen');
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
    await expect(page.locator(':focus')).toHaveAttribute('aria-label', /^Nachrichten Probe 24/);
    await page.keyboard.press('ArrowUp');
    await expect(page.getByRole('button', { name: 'Sender', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(page.getByRole('tab', { name: 'Favoriten' })).toBeFocused();
  });

  test('tv shelf reorders in action mode', async ({ page }) => {
    await tv(page);
    await page.keyboard.press('ArrowRight');
    await expect(page.locator(':focus')).toHaveAttribute('aria-label', 'Testfunk Rock abspielen');
    await page.keyboard.press('ContextMenu');
    const bar = page.getByRole('toolbar', { name: 'Aktionen für Testfunk Rock' });
    await expect(bar).toBeVisible();
    await expect(page.locator(':focus')).toHaveAttribute('aria-label', 'Nach vorn');
    // Left and right stay on the bar.
    await page.keyboard.press('ArrowRight');
    await expect(page.locator(':focus')).toHaveAttribute('aria-label', 'Nach hinten');
    await page.keyboard.press('Enter');
    expect((await tileNames(page)).slice(0, 3)).toEqual([
      'Beispielwelle Pop',
      'Alpenradio Musterberg',
      'Testfunk Rock',
    ]);
    await expect(
      page.getByRole('status').filter({ hasText: 'Testfunk Rock ist jetzt auf Platz 3.' }),
    ).toHaveCount(1);
    // The focus stays on the bar, on the same action; Back closes it and returns to the tile.
    await expect(page.locator(':focus')).toHaveAttribute('aria-label', 'Nach hinten');
    await page.keyboard.press('Escape');
    await expect(bar).toHaveCount(0);
    await expect(page.locator(':focus')).toHaveAttribute('aria-label', 'Testfunk Rock abspielen');
  });

  test('tv shelf: a long OK opens the actions, a short one plays', async ({ page }) => {
    await tv(page);
    await page.keyboard.down('Enter');
    await page.waitForTimeout(750);
    await expect(page.getByRole('toolbar', { name: /^Aktionen für/ })).toBeVisible();
    await page.keyboard.up('Enter');
    // Releasing the long press neither plays nor runs an action.
    await expect(page.getByRole('button', { name: 'Stopp' })).toHaveCount(0);
    expect((await tileNames(page))[0]).toBe('Beispielwelle Pop');
    await expect(page.locator(':focus')).toHaveAttribute('aria-label', 'Nach hinten');
  });

  test('tv shelf remove keeps focus', async ({ page }) => {
    await tv(page);
    const remove = async (index: number) => {
      await shelf(page).locator('.tile-button').nth(index).focus();
      await page.keyboard.press('ContextMenu');
      await page.getByRole('button', { name: 'Entfernen', exact: true }).focus();
      await page.keyboard.press('Enter');
    };
    // In the middle: the next tile takes the place (and the focus).
    await remove(2);
    await expect(page.locator(':focus')).toHaveAttribute('aria-label', 'Jazzkeller Demo abspielen');
    expect(await tileNames(page)).toHaveLength(6);
    // The last one: the focus goes to the previous tile.
    await remove(5);
    await expect(page.locator(':focus')).toHaveAttribute('aria-label', 'Klassik Muster abspielen');
    // Undo puts the last one back where it was.
    await page.getByRole('button', { name: 'Rückgängig' }).click();
    expect((await tileNames(page)).at(-1)).toBe(
      'Electro Sample FM mit einem sehr langen Sendernamen',
    );
    // Down to the last one: the shelf is empty, the focus goes to the tabs.
    for (let i = 0; i < 6; i++) await remove(0);
    await expect(page.getByRole('tab', { name: 'Favoriten' })).toBeFocused();
    await expect(page.locator('body')).not.toBeFocused();
  });

  test('tv band: a long title is clamped to two lines, pills labelled', async ({ page }) => {
    await tv(page, SEVEN, { lastStationId: 's7' });
    const band = page.locator('.player');
    const name = band.getByRole('heading');
    await expect(name).toHaveText(/^Electro Sample FM/);
    const lines = (loc: ReturnType<Page['locator']>) =>
      loc.evaluate(
        (el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight),
      );
    expect(await lines(name)).toBeLessThanOrEqual(2.05);
    await page.evaluate(() =>
      localStorage.setItem(
        'sysradio:fake-title',
        JSON.stringify('Ein sehr langer Titel mit vielen Wörtern '.repeat(8).trim()),
      ),
    );
    await page.getByRole('button', { name: 'Abspielen', exact: true }).click();
    const title = band.locator('.song-title');
    await expect(title).toBeVisible();
    expect(await lines(title)).toBeLessThanOrEqual(2.05);
    expect(await lines(title)).toBeGreaterThan(1.5);
    // Clamped: there is more text than the two lines show.
    expect(await title.evaluate((el) => el.scrollHeight > el.clientHeight + 1)).toBe(true);
    for (const text of ['Stopp', 'Zurück', 'Weiter', 'Favorit', 'Timer', 'Bühne'])
      await expect(band.locator('.pill-text', { hasText: text }).first()).toBeVisible();
    await expect(band.locator('.line')).toContainText(/^läuft seit \d\d:\d\d · DE · MP3/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      960,
    );
  });

  for (const language of ['de', 'en', 'es', 'fr', 'ko', 'tr'])
    test(`tv band: one row of pills, a steady band (${language})`, async ({ page }) => {
      await tv(page, SEVEN, { lastStationId: 's2', language });
      await page.locator('.pill.main').click();
      await expect(page.locator('.player .song-title')).toBeVisible();
      const band = page.locator('.player');
      const box = (await band.boundingBox())!;
      expect(box.height / 540).toBeGreaterThanOrEqual(0.3);
      expect(box.height / 540).toBeLessThanOrEqual(0.5);
      const checkRow = async (state: string) => {
        const centres = await band.locator('.pill').evaluateAll((els) =>
          els.map((el) => {
            const r = el.getBoundingClientRect();
            return Math.round(r.top + r.height / 2);
          }),
        );
        expect(new Set(centres).size, `${language} ${state}`).toBe(1);
        for (const pill of await band.locator('.pill').all()) {
          const r = (await pill.boundingBox())!;
          expect(r.x + r.width).toBeLessThanOrEqual(box.x + box.width);
        }
        // The visible texts are part of the accessible names (WCAG 2.5.3).
        for (const pill of await band.locator('.pill').all()) {
          const text = (await pill.locator('.pill-text').allTextContents()).join(' ').trim();
          const label = (await pill.getAttribute('aria-label')) ?? '';
          if (text)
            expect(label.toLowerCase(), `${language} ${state} ${label}`).toContain(
              text.toLowerCase(),
            );
        }
      };
      await checkRow('idle');
      // A running timer swaps the pill's text for the remaining time (the longest choice).
      await band.locator('.sleep > button.pill').click();
      await page.getByRole('radio').nth(6).click();
      await page.keyboard.press('Escape');
      await expect(band.locator('.timer-text')).toBeVisible();
      await checkRow('timer');
    });

  test('tv: the switch and a full first row fit without scrolling, the undo notice stays in view', async ({
    page,
  }) => {
    await tv(page);
    const panel = page.locator('main');
    const switcher = page.locator('.switcher');
    const first = shelf(page).locator('.tile-button').first();
    await first.focus();
    const pbox = (await panel.boundingBox())!;
    const sbox = (await switcher.boundingBox())!;
    expect(sbox.y).toBeGreaterThanOrEqual(pbox.y - 0.5);
    const tbox = (await first.boundingBox())!;
    expect(tbox.y + tbox.height).toBeLessThanOrEqual(pbox.y + pbox.height + 0.5);
    expect(await panel.evaluate((el) => el.scrollTop)).toBe(0);
    // Remove: the notice with Undo is on screen, Undo restores the tile and the focus follows it.
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ContextMenu');
    await page.getByRole('button', { name: 'Entfernen', exact: true }).focus();
    await page.keyboard.press('Enter');
    const undo = page.getByRole('button', { name: 'Rückgängig' });
    await expect(undo).toBeInViewport({ ratio: 1 });
    await undo.focus();
    await page.keyboard.press('Enter');
    expect((await tileNames(page))[1]).toBe('Testfunk Rock');
    await expect(page.locator(':focus')).toHaveAttribute('aria-label', 'Testfunk Rock abspielen');
  });

  test('tv shelf: closing the edit dialog returns the focus to the tile', async ({ page }) => {
    await tv(page);
    await page.evaluate(() =>
      localStorage.setItem(
        'sysradio:library',
        JSON.stringify({
          favorites: [
            {
              id: 'custom:1',
              name: 'Eigener Sender',
              url: 'https://example.org/own.mp3',
              homepage: '',
              favicon: '',
              tags: [],
              country: '',
              countryCode: '',
              language: '',
              codec: '',
              bitrate: 0,
            },
          ],
          recent: [],
        }),
      ),
    );
    await page.reload();
    await page.getByRole('button', { name: 'Eigener Sender abspielen' }).focus();
    await page.keyboard.press('ContextMenu');
    await page.getByRole('button', { name: 'Eigener Sender bearbeiten' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator(':focus')).toHaveAttribute('aria-label', 'Eigener Sender abspielen');
  });
});

test.describe('spectrum setting names only what exists', () => {
  test('desktop: floating player and stage', async ({ page }) => {
    await open(page, ['s1']);
    await page.getByRole('tab', { name: 'Einstellungen' }).click();
    await expect(
      page.getByRole('switch', {
        name: 'Animiertes Spektrum im Floating Player und auf der Bühne',
      }),
    ).toBeVisible();
  });

  for (const sim of ['phone', 'tv']) {
    test(`${sim}: the stage only (no floating player there)`, async ({ page }) => {
      await open(page, ['s1'], {}, `/?simulate=${sim}`);
      await page.getByRole('tab', { name: 'Einstellungen' }).click();
      await expect(page.getByText('Floating Player')).toHaveCount(0);
      await expect(
        page.getByRole('switch', { name: 'Animiertes Spektrum auf der Bühne' }),
      ).toBeVisible();
    });
  }
});

test('stage wave: redraws while sound plays and stops when playback ends', async ({ page }) => {
  await page.clock.install();
  await open(page, ['s1']);
  await page.getByRole('button', { name: 'Beispielwelle Pop abspielen' }).click();
  const player = page.getByRole('region', { name: 'Player' });
  await player.getByRole('button', { name: 'Schlaf-Timer' }).click();
  await page.getByRole('radio', { name: '15 Minuten' }).click();
  await page.keyboard.press('Escape');
  await player.getByRole('button', { name: 'Bühne öffnen' }).click();
  await expect(page.getByTestId('stage-wave')).toBeVisible();
  await page.evaluate(() => {
    const w = window as unknown as { frames: number };
    w.frames = 0;
    const original = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => {
      w.frames++;
      return original(cb);
    };
  });
  const frames = () => page.evaluate(() => (window as unknown as { frames: number }).frames);
  await page.clock.runFor(1000);
  expect(await frames()).toBeGreaterThan(20);
  await page.clock.fastForward('15:10');
  await expect(page.getByTestId('stage').getByText('Gestoppt')).toBeVisible();
  const before = await frames();
  await page.clock.runFor(5000);
  // The clock may use timers, but the wave no longer asks for frames.
  expect(await frames()).toBe(before);
});
