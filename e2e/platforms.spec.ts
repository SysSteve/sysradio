import { expect, test, type Page } from '@playwright/test';
import { open } from './helpers';

/**
 * The UI follows the platform's capabilities (`?simulate=…` in the browser variant): phone,
 * TV, Linux on Wayland and packages that can only point to a new release. Screenshots go to
 * test-results/screens/platform-*.png for a look before finishing a change.
 */
test.use({ locale: 'de-DE' });

const shot = (page: Page, name: string, scheme: string) =>
  page.screenshot({ path: `test-results/screens/platform-${name}-${scheme}.png` });

/** Switches and buttons that only make sense in a desktop window. */
async function expectNoDesktopControls(page: Page, openSettings = true, festive = true) {
  await expect(page.getByRole('button', { name: 'Immer im Vordergrund' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Floating Player' })).toHaveCount(0);
  if (openSettings) await page.getByRole('tab', { name: 'Einstellungen' }).click();
  await expect(page.getByRole('switch', { name: /Beim Anmelden starten/ })).toHaveCount(0);
  await expect(page.getByRole('switch', { name: /Infobereich/ })).toHaveCount(0);
  await expect(page.getByRole('switch', { name: /Vordergrund/ })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Tastenkürzel' })).toHaveCount(0);
  // Settings that work everywhere stay.
  await expect(page.getByRole('switch', { name: 'Weihnachtsmodus' })).toHaveCount(festive ? 1 : 0);
}

test('desktop without simulation keeps every window control', async ({ page }) => {
  await open(page, ['s1']);
  await expect(page.locator('html')).toHaveAttribute('data-form', 'desktop');
  await expect(page.getByRole('button', { name: 'Immer im Vordergrund' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Floating Player' })).toBeVisible();
  await expect(page.getByRole('slider', { name: 'Lautstärke' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Stumm schalten/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Einstellungen' }).click();
  await expect(page.getByRole('switch', { name: /Beim Anmelden starten/ })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Systemweit' })).toBeVisible();
});

test('phone and desktop keep the holiday animation in season', async ({ page }) => {
  await page.clock.install({ time: new Date(2026, 11, 20, 12, 0) });
  for (const path of ['/?simulate=phone', '/']) {
    await open(page, ['s1'], { festive: 'auto' }, path);
    await expect(page.getByTestId('winter-scene')).toBeVisible();
    await page.getByRole('tab', { name: 'Einstellungen' }).click();
    await expect(page.getByRole('switch', { name: 'Weihnachtsmodus' })).toBeVisible();
    await page.evaluate(() => sessionStorage.clear());
  }
});

test.describe('phone', () => {
  test.use({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true });

  for (const scheme of ['light', 'dark'] as const)
    test(`phone (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await open(page, ['s1', 's2', 's7'], {}, '/?simulate=phone');
      await expect(page.locator('html')).toHaveAttribute('data-form', 'phone');
      await page
        .getByRole('button', { name: /abspielen$/ })
        .first()
        .tap();
      await expect(page.getByText('Beispiel-Interpret – Beispieltitel')).toBeVisible();
      await expect(page.getByRole('slider', { name: 'Lautstärke' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Stumm/ })).toHaveCount(0);
      await shot(page, 'phone-favorites', scheme);

      // Every target in the player and the list takes a finger (44 px); no tooltip on touch.
      const targets = page.locator(
        'button:visible, select:visible, input:visible:not([role="switch"])',
      );
      for (const target of await targets.all()) {
        const box = (await target.boundingBox())!;
        const name = (await target.getAttribute('aria-label')) ?? (await target.textContent());
        expect(Math.round(box.height), `${name} height`).toBeGreaterThanOrEqual(44);
        expect(Math.round(box.width), `${name} width`).toBeGreaterThanOrEqual(44);
      }
      await page.getByRole('button', { name: 'Nächster Favorit' }).hover();
      await page.waitForTimeout(600);
      await expect(page.locator('.tooltip')).toHaveCount(0);
      // Dragging a favourite moves the row, not the page.
      await expect(page.getByRole('button', { name: /verschieben/ }).first()).toHaveCSS(
        'touch-action',
        'none',
      );
      // Touch screens keep :hover after a tap; buttons and rows must not keep a hover look.
      const plain = (selector: string) =>
        page
          .locator(selector)
          .last()
          .evaluate((el) => getComputedStyle(el).backgroundColor);
      for (const selector of ['.icon-btn', '.row:not(.current)', '.tab[aria-selected="false"]']) {
        const before = await plain(selector);
        await page.locator(selector).last().hover();
        await page.waitForTimeout(250); // past the rows' colour transition
        expect(await plain(selector), `${selector} after hover`).toBe(before);
      }

      await page.getByRole('button', { name: 'Schlaf-Timer' }).tap();
      await expect(page.getByRole('radio', { name: '30 Minuten' })).toBeVisible();
      await shot(page, 'phone-sleep', scheme);
      await page.getByRole('radio', { name: 'Aus' }).tap();

      await page.getByRole('tab', { name: 'Suchen' }).tap();
      await page.getByRole('heading', { name: /^Beliebt/ }).waitFor();
      await shot(page, 'phone-search', scheme);
      await page.getByRole('tab', { name: 'Equalizer' }).tap();
      await shot(page, 'phone-equalizer', scheme);
      await expectNoDesktopControls(page);
      await shot(page, 'phone-settings', scheme);

      // Narrowest phone: no sideways scrolling, and the sleep timer is still there. The
      // hardware keys set the volume: no slider, no mute button.
      await page.setViewportSize({ width: 320, height: 640 });
      expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(320);
      await page.getByRole('tab', { name: 'Favoriten' }).tap();
      await expect(page.getByRole('button', { name: 'Schlaf-Timer' })).toBeVisible();
      await expect(page.getByRole('slider', { name: 'Lautstärke' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Stumm/ })).toHaveCount(0);
      await shot(page, 'phone-narrow', scheme);
      await page.getByRole('button', { name: 'Schlaf-Timer' }).tap();
      await expect(page.getByRole('radio', { name: '30 Minuten' })).toBeInViewport();
      await shot(page, 'phone-narrow-sleep', scheme);
    });
});

test.describe('tv', () => {
  test.use({ viewport: { width: 960, height: 540 } });

  /** Name of the focused control (its aria-label or text). */
  const focusName = (page: Page) =>
    page.evaluate(() => {
      const el = document.activeElement as HTMLInputElement | null;
      const label = el?.labels?.[0]?.textContent;
      return (el?.getAttribute('aria-label') ?? label ?? el?.textContent ?? '').trim();
    });

  /** Presses `key` until the focused control's name matches, as someone with a remote would. */
  async function pressUntil(page: Page, key: string, name: RegExp, limit = 12) {
    for (let i = 0; i < limit; i++) {
      if (name.test(await focusName(page))) return;
      await page.keyboard.press(key);
    }
    expect(await focusName(page)).toMatch(name);
  }

  const ring = (page: Page) =>
    page.locator(':focus').evaluate((el) => parseFloat(getComputedStyle(el).outlineWidth));

  for (const scheme of ['light', 'dark'] as const)
    test(`tv: remote only, from the start to playing, search, settings (${scheme})`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      // The last station is selected, not playing: the focus starts on the play button.
      await open(page, ['s1', 's2', 's7'], { lastStationId: 's2' }, '/?simulate=tv');
      await expect(page.locator('html')).toHaveAttribute('data-form', 'tv');
      await expect(page.locator(':focus')).toHaveAttribute('aria-label', 'Abspielen');
      // The focus can be seen from the sofa: a 3 px ring, and no tooltip pops up.
      expect(await ring(page)).toBeGreaterThanOrEqual(3);
      await page.waitForTimeout(600);
      await expect(page.locator('.tooltip')).toHaveCount(0);
      // A remote cannot drag: no handles, the arrow buttons move favourites.
      await expect(page.getByRole('button', { name: /verschieben/ })).toHaveCount(0);
      await shot(page, 'tv-start', scheme);

      // OK plays.
      await page.keyboard.press('Enter');
      await expect(page.getByText('Beispiel-Interpret – Beispieltitel')).toBeVisible();
      await expect(page.locator(':focus')).toHaveAttribute('aria-label', 'Stopp');
      await shot(page, 'tv-playing', scheme);

      // Media keys belong to the native media session: the page does not switch stations.
      const station = await page.locator('.player .name').textContent();
      await page.keyboard.press('MediaTrackNext');
      await expect(page.locator('.player .name')).toHaveText(station!);

      // Right past the transport buttons into the list (at the height of the controls lies the
      // button below the favourites), up to a station, OK plays that one.
      await pressUntil(page, 'ArrowRight', /^Sender per Adresse hinzufügen$/, 6);
      await pressUntil(page, 'ArrowUp', /^Electro Sample FM.*abspielen$/, 3);
      expect(await ring(page)).toBeGreaterThanOrEqual(3);
      await shot(page, 'tv-focus-list', scheme);
      await page.keyboard.press('Enter');
      await expect(page.locator('.player .name')).toHaveText(/^Electro Sample FM/);

      // Up to the tabs, right to the search, down into the field, type (the on-screen keyboard).
      await pressUntil(page, 'ArrowUp', /^Favoriten$/);
      await page.keyboard.press('ArrowRight');
      await expect(page.getByRole('tab', { name: 'Suchen' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
      await page.keyboard.press('ArrowDown');
      const field = page.getByRole('searchbox');
      await expect(field).toBeFocused();
      // The field gets its own keyboard mode back right after the D-pad held the keyboard
      // closed (on the TV, OK then opens it; scripts/android.sh tv checks that on the device).
      await expect(field).toHaveAttribute('enterkeyhint', 'search');
      await expect(field).not.toHaveAttribute('inputmode', 'none');
      await page.keyboard.type('Nachrichten');
      await page.keyboard.press('Enter');
      await expect(
        page.getByRole('button', { name: 'Nachrichten Probe 24 abspielen' }),
      ).toBeVisible();
      // Down leaves the field (left and right would move the caret).
      await pressUntil(page, 'ArrowDown', /^Nachrichten Probe 24 abspielen$/);
      await page.keyboard.press('ArrowRight');
      await expect(page.locator(':focus')).toHaveAttribute(
        'aria-label',
        'Nachrichten Probe 24 zu Favoriten hinzufügen',
      );
      await page.keyboard.press('Enter');
      await expect(page.locator(':focus')).toHaveAttribute('aria-pressed', 'true');
      await shot(page, 'tv-search', scheme);

      // Back (Esc in the browser) returns to the favourites, which now hold the new station.
      await page.keyboard.press('Escape');
      await expect(page.getByRole('tab', { name: 'Favoriten' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
      await expect(
        page.getByRole('button', { name: 'Nachrichten Probe 24 abspielen' }),
      ).toBeVisible();

      // Settings: along the tabs to the gear, down into the page, OK flips a switch.
      await pressUntil(page, 'ArrowUp', /^Favoriten$/);
      await pressUntil(page, 'ArrowRight', /^Einstellungen$/);
      await expect(page.getByRole('tab', { name: 'Einstellungen' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
      // No holiday switch on the TV (the animation never runs there); the others work.
      await expect(page.getByRole('switch', { name: 'Weihnachtsmodus' })).toHaveCount(0);
      const announce = page.getByRole('switch', { name: /^Titelwechsel/ });
      await pressUntil(page, 'ArrowDown', /^Titelwechsel/, 20);
      await expect(announce).toBeFocused();
      const before = await announce.isChecked();
      await page.keyboard.press('Enter');
      expect(await announce.isChecked()).toBe(!before);
      await page.keyboard.press('Enter');
      expect(await announce.isChecked()).toBe(before);
      await shot(page, 'tv-settings', scheme);
      await expectNoDesktopControls(page, false, false);
      // And out again with Back.
      await page.keyboard.press('Escape');
      await expect(page.getByRole('tab', { name: 'Favoriten' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
      expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(960);
    });

  test('tv: no app volume, the TV remote owns it (slider and mute button are absent)', async ({
    page,
  }) => {
    // A quiet volume saved by an older version must not matter.
    await open(
      page,
      ['s1', 's2'],
      { lastStationId: 's2', volume: 0.3, muted: true },
      '/?simulate=tv',
    );
    await expect(page.locator('html')).toHaveAttribute('data-form', 'tv');
    await expect(page.locator('.player')).toBeVisible();
    await expect(page.getByRole('slider', { name: 'Lautstärke' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Stumm/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Abspielen', exact: true })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Stopp' })).toBeVisible();
  });

  test('tv: transport group centred on the card, sleep timer at the right edge', async ({
    page,
  }) => {
    await open(page, ['s1', 's2'], { lastStationId: 's2' }, '/?simulate=tv');
    await expect(page.getByRole('button', { name: 'Abspielen', exact: true })).toBeVisible();
    const card = (await page.locator('.player').boundingBox())!;
    const play = (await page
      .getByRole('button', { name: 'Abspielen', exact: true })
      .boundingBox())!;
    const prev = (await page.getByRole('button', { name: 'Vorheriger Favorit' }).boundingBox())!;
    const next = (await page.getByRole('button', { name: 'Nächster Favorit' }).boundingBox())!;
    expect(Math.abs(play.x + play.width / 2 - (card.x + card.width / 2))).toBeLessThanOrEqual(2);
    const moon = (await page.getByRole('button', { name: /^Schlaf-Timer/ }).boundingBox())!;
    expect(moon.x).toBeGreaterThan(next.x + next.width);
    expect(card.x + card.width - (moon.x + moon.width)).toBeLessThanOrEqual(24);
    // Previous and next sit symmetrically around play.
    expect(
      Math.abs(play.x - (prev.x + prev.width) - (next.x - (play.x + play.width))),
    ).toBeLessThanOrEqual(2);
  });

  test('tv: no holiday animation even in season, the spectrum shows', async ({ page }) => {
    await page.clock.install({ time: new Date(2026, 11, 20, 12, 0) });
    await open(page, ['s1'], { festive: 'auto' }, '/?simulate=tv');
    await expect(page.locator('.player').getByRole('heading')).toBeVisible();
    await expect(page.getByTestId('festive')).toHaveCount(0);
    await expect(page.getByTestId('winter-scene')).toHaveCount(0);
    await expect(page.getByTestId('festive-tree')).toHaveCount(0);
    await expect(page.getByTestId('spectrum')).toBeVisible();
    // The saved setting is untouched.
    expect(await page.evaluate(() => localStorage.getItem('sysradio:settings'))).toContain(
      '"festive":"auto"',
    );
  });

  test.describe('ambient screen', () => {
    /** Starts the station with the remote's OK key; the clock is under the test's control. */
    async function playOnTv(page: Page, scheme: 'light' | 'dark' = 'dark') {
      await page.emulateMedia({ colorScheme: scheme });
      await page.clock.install();
      await open(page, ['s1', 's2'], { lastStationId: 's2' }, '/?simulate=tv');
      await expect(page.locator(':focus')).toHaveAttribute('aria-label', 'Abspielen');
      await page.keyboard.press('Enter');
      await expect(page.getByText('Beispiel-Interpret – Beispieltitel')).toBeVisible();
    }

    const ambient = (page: Page) => page.getByTestId('ambient');

    for (const scheme of ['light', 'dark'] as const)
      test(`tv: after 5 minutes of rest the ambient screen shows station and title (${scheme})`, async ({
        page,
      }) => {
        await playOnTv(page, scheme);
        const name = (await page.locator('.player h1').textContent())!.trim();
        await page.clock.fastForward('04:50');
        await expect(ambient(page)).toHaveCount(0);
        await page.clock.fastForward('00:20');
        await expect(ambient(page)).toBeVisible();
        // A region with a name, the station and the song; no controls, dark in both themes.
        await expect(ambient(page)).toHaveAccessibleName('Ruhebildschirm');
        await expect(ambient(page).getByText(name, { exact: true })).toBeVisible();
        await expect(ambient(page).getByText('Beispiel-Interpret – Beispieltitel')).toBeVisible();
        await expect(ambient(page).getByRole('button')).toHaveCount(0);
        expect(await ambient(page).evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
          'rgb(5, 5, 7)',
        );
        await page.waitForTimeout(1200); // past the fade-in
        await shot(page, 'tv-ambient', scheme);
      });

    test('tv: the block hops to a new place every minute and stays inside the screen', async ({
      page,
    }) => {
      await playOnTv(page);
      await page.clock.fastForward('05:01');
      const block = page.locator('[data-testid="ambient"] .block');
      await expect(block).toBeVisible();
      const seen = new Set<string>();
      for (let i = 0; i < 6; i++) {
        const box = (await block.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(960);
        expect(box.y + box.height).toBeLessThanOrEqual(540);
        seen.add(`${Math.round(box.x)}/${Math.round(box.y)}`);
        await page.clock.runFor(61_000);
      }
      expect(seen.size).toBeGreaterThan(3);
    });

    test('tv: a key wakes the app and does nothing else; the focus returns', async ({ page }) => {
      await playOnTv(page);
      for (const key of ['Enter', 'Escape', 'ArrowRight']) {
        await page.clock.fastForward('05:01');
        await expect(ambient(page)).toBeVisible();
        await page.keyboard.press(key);
        await expect(ambient(page)).toHaveCount(0);
        // Still playing (OK did not stop it), and the focus is back on the button it was on.
        await expect(page.locator(':focus')).toHaveAttribute('aria-label', 'Stopp');
        await expect(page.getByText('Beispiel-Interpret – Beispieltitel')).toBeVisible();
      }
      // The next key works as usual again: OK stops.
      await page.keyboard.press('Enter');
      await expect(page.getByRole('button', { name: 'Abspielen', exact: true })).toBeVisible();
    });

    test('tv: no ambient screen without playback, and none after stopping', async ({ page }) => {
      await page.clock.install();
      await open(page, ['s1', 's2'], { lastStationId: 's2' }, '/?simulate=tv');
      await expect(page.locator(':focus')).toHaveAttribute('aria-label', 'Abspielen');
      await page.clock.fastForward('10:00');
      await expect(ambient(page)).toHaveCount(0);
      await page.keyboard.press('Enter');
      await expect(page.getByRole('button', { name: 'Stopp' })).toBeVisible();
      await page.clock.fastForward('04:00');
      await page.keyboard.press('Enter'); // stops, the rest period starts anew
      await expect(page.getByRole('button', { name: 'Abspielen', exact: true })).toBeVisible();
      await page.clock.fastForward('10:00');
      await expect(ambient(page)).toHaveCount(0);
    });

    test('tv: while the ambient screen shows, the spectrum is not drawn', async ({ page }) => {
      await playOnTv(page);
      await page.clock.fastForward('05:01');
      await expect(ambient(page)).toBeVisible();
      await page.evaluate(() => {
        const w = window as unknown as { frames: number };
        w.frames = 0;
        const original = window.requestAnimationFrame.bind(window);
        window.requestAnimationFrame = (cb) => {
          w.frames++;
          return original(cb);
        };
      });
      await page.clock.runFor(2000);
      expect(await page.evaluate(() => (window as unknown as { frames: number }).frames)).toBe(0);
    });
  });

  test('tv: nothing selected, the focus starts on the first station', async ({ page }) => {
    await open(page, ['s1', 's2'], {}, '/?simulate=tv');
    await expect(page.locator(':focus')).toHaveAttribute('aria-label', /abspielen$/);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Stopp' })).toBeVisible();
  });
});

test.describe('ambient screen outside the TV', () => {
  test.use({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true });

  for (const path of ['/?simulate=phone', '/']) {
    test(`never shows on ${path === '/' ? 'desktop' : 'a phone'}`, async ({ page }) => {
      await page.clock.install();
      await open(page, ['s1'], {}, path);
      await page
        .getByRole('button', { name: /abspielen$/ })
        .first()
        .click();
      await expect(page.getByText('Beispiel-Interpret – Beispieltitel')).toBeVisible();
      await page.clock.fastForward('30:00');
      await expect(page.getByTestId('ambient')).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^Stopp/ }).first()).toBeVisible();
    });
  }
});

test('outdated WebView: a hint with a way on, the app opens anyway', async ({ browser }) => {
  const context = await browser.newContext({
    locale: 'de-DE',
    userAgent:
      'Mozilla/5.0 (Linux; Android 9; AFTKA Build/PS7633; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/98.0.4758.101 Mobile Safari/537.36',
  });
  const page = await context.newPage();
  await open(page, ['s1']);
  await expect(
    page.getByRole('heading', { name: 'Die WebView auf diesem Gerät ist zu alt' }),
  ).toBeVisible();
  await expect(page.getByText(/Hier läuft Version 98, SysRadio braucht 105/)).toBeVisible();
  const anyway = page.getByRole('button', { name: 'Trotzdem öffnen' });
  await expect(anyway).toBeFocused();
  await shot(page, 'webview-outdated', 'light');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: /abspielen$/ }).first()).toBeVisible();
  await context.close();
});

for (const scheme of ['light', 'dark'] as const) {
  test(`wayland: no system-wide column, a pointer to the system settings (${scheme})`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page, [], {}, '/?simulate=wayland');
    await page.getByRole('tab', { name: 'Einstellungen' }).click();
    const heading = page.getByRole('heading', { name: 'Tastenkürzel' });
    await heading.scrollIntoViewIfNeeded();
    await expect(page.getByText(/in den Systemeinstellungen deines Desktops an/)).toBeVisible();
    await expect(page.getByRole('columnheader')).toHaveText(['Aktion', 'In der App']);
    await expect(page.getByRole('rowheader', { name: 'Fenster anzeigen' })).toHaveCount(0);
    await expect(page.getByText(/Strg, Alt oder die Windows-Taste/)).toHaveCount(0);
    // Window features of the desktop stay.
    await expect(page.getByRole('switch', { name: /Beim Anmelden starten/ })).toBeVisible();
    await shot(page, 'wayland-shortcuts', scheme);
  });

  test(`store: no update switch, no check, no bar (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page, ['s1'], {}, '/?simulate=store');
    // Even with a newer version on offer, nothing asks for it.
    await page.evaluate(() => localStorage.setItem('sysradio:fake-update', '9.9.9'));
    await page.getByRole('tab', { name: 'Einstellungen' }).click();
    await expect(page.getByText(/Updates kommen über den Amazon Appstore/)).toBeVisible();
    await expect(page.getByRole('switch', { name: /Automatisch nach Updates suchen/ })).toHaveCount(
      0,
    );
    await expect(page.getByRole('button', { name: 'Nach Updates suchen' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Update' })).toHaveCount(0);
    await shot(page, 'store-settings', scheme);
  });

  test(`notify: a new version is pointed to, not installed (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.addInitScript(() => {
      // Record what "View" opens instead of opening a browser tab.
      window.open = (url) => {
        (window as unknown as { opened: string[] }).opened ??= [];
        (window as unknown as { opened: string[] }).opened.push(String(url));
        return null;
      };
    });
    await open(page, ['s1'], {}, '/?simulate=notify');
    // The automatic check a few seconds after start finds it.
    await page.evaluate(() => localStorage.setItem('sysradio:fake-update', '9.9.9'));
    const bar = page.getByRole('region', { name: 'Update' });
    await expect(bar.getByText('Version 9.9.9 ist da.')).toBeVisible();
    await expect(bar.getByRole('button', { name: 'Jetzt aktualisieren' })).toHaveCount(0);
    await shot(page, 'notify-bar', scheme);
    await bar.getByRole('button', { name: 'Ansehen' }).click();
    expect(await page.evaluate(() => (window as unknown as { opened: string[] }).opened)).toEqual([
      'https://github.com/SysSteve/sysradio/releases/tag/v9.9.9',
    ]);
    await bar.getByRole('button', { name: 'Später' }).click();
    await expect(bar).toHaveCount(0);
  });
}
