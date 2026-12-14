import { expect, test, type Page } from '@playwright/test';
import { open } from './helpers';

test.use({ locale: 'de-DE' });

const title = 'Beispiel-Interpret – Beispieltitel';

test('likes survive restart and clearing song history, independent of station favorites', async ({
  page,
}) => {
  await open(page);
  const player = page.getByRole('region', { name: 'Player' });
  const heart = player.getByRole('button', { name: /als Lieblingssong markieren/ });
  await expect(heart).toHaveCount(0);
  await page.getByRole('button', { name: 'Testfunk Rock abspielen' }).click();
  await heart.click();
  await expect(heart).toHaveAttribute('aria-pressed', 'true');
  await expect(player.getByRole('button', { name: /^Favorit$/ })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await page.getByRole('tab', { name: 'Verlauf' }).click();
  await page.getByRole('button', { name: 'Songverlauf', exact: true }).click();
  const history = page.getByRole('list', { name: 'Songverlauf' });
  await expect(history.getByText(title)).toBeVisible();
  await expect(history.getByText('Testfunk Rock')).toBeVisible();
  await expect(history.locator('time')).toHaveCount(1);
  await page.getByRole('button', { name: 'Songverlauf leeren' }).click();
  await expect(history).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Songverlauf', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(history.getByText(title)).toBeVisible();
  await page.getByRole('button', { name: 'Songverlauf leeren' }).click();
  await page.reload();
  await page.getByRole('tab', { name: 'Verlauf' }).click();
  await expect(page.getByRole('button', { name: 'Testfunk Rock abspielen' })).toBeVisible();
  await page.getByRole('button', { name: 'Songverlauf', exact: true }).click();
  await expect(history).toHaveCount(0);
  await page.getByRole('tab', { name: 'Favoriten' }).click();
  await page.getByRole('button', { name: 'Lieblingssongs' }).click();
  const likes = page.getByRole('list', { name: 'Lieblingssongs' });
  await expect(likes.getByText(title)).toBeVisible();
  await likes.getByRole('button', { name: /als Lieblingssong markieren/ }).click();
  await expect(likes).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Lieblingssongs' })).toBeFocused();
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(likes.getByText(title)).toBeVisible();
});

test('songs can be liked from history and only searched by explicit choice', async ({ page }) => {
  await page.addInitScript(() => {
    window.open = (url) => {
      sessionStorage.setItem('external', String(url));
      return null;
    };
  });
  await open(page, ['s1']);
  await page.getByRole('button', { name: 'Beispielwelle Pop abspielen' }).click();
  await page.getByRole('tab', { name: 'Verlauf' }).click();
  await page.getByRole('button', { name: 'Songverlauf', exact: true }).click();
  const list = page.getByRole('list', { name: 'Songverlauf' });
  await list.getByRole('button', { name: /als Lieblingssong markieren/ }).click();
  await expect(
    page
      .getByRole('region', { name: 'Player' })
      .getByRole('button', { name: /als Lieblingssong markieren/ }),
  ).toHaveAttribute('aria-pressed', 'true');
  const search = list.getByRole('button', { name: /suchen$/ });
  await search.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(search).toBeFocused();
  expect(await page.evaluate(() => sessionStorage.getItem('external'))).toBeNull();
  await search.click();
  await page.getByRole('button', { name: 'YouTube' }).click();
  expect(await page.evaluate(() => sessionStorage.getItem('external'))).toBe(
    'https://www.youtube.com/results?search_query=' + encodeURIComponent(title),
  );
  await page.reload();
  await page.getByRole('tab', { name: 'Verlauf' }).click();
  await page.getByRole('button', { name: 'Songverlauf', exact: true }).click();
  await expect(list.getByText(title)).toBeVisible();
});

test('turning off song history still allows manual likes on a phone', async ({ page }) => {
  await open(page, ['s1'], {}, '/?simulate=phone');
  await page.getByRole('tab', { name: 'Einstellungen' }).click();
  await page.getByRole('switch', { name: 'Songverlauf speichern' }).click();
  await page.reload();
  await page.getByRole('button', { name: 'Beispielwelle Pop abspielen' }).click();
  await page.getByRole('button', { name: /als Lieblingssong markieren/ }).click();
  await page.getByRole('button', { name: 'Lieblingssongs' }).click();
  await expect(page.getByRole('list', { name: 'Lieblingssongs' }).getByText(title)).toBeVisible();
  await page.getByRole('tab', { name: 'Verlauf' }).click();
  await page.getByRole('button', { name: 'Songverlauf', exact: true }).click();
  await expect(page.getByText(/Songverlauf ist .* ausgeschaltet/)).toBeVisible();
});

interface Entry {
  title: string;
  station: string;
  heardAt: number;
  stationId?: string;
  favicon?: string;
}

/** Writes the stored song history (as an older or newer version of the app would have) and reloads. */
async function seedHistory(page: Page, entries: Entry[]) {
  await page.evaluate(
    (list) => localStorage.setItem('sysradio:songHistory', JSON.stringify(list)),
    entries,
  );
  await page.reload();
}

async function showHistory(page: Page) {
  await page.getByRole('tab', { name: 'Verlauf' }).click();
  await page.getByRole('button', { name: 'Songverlauf', exact: true }).click();
  return page.getByRole('list', { name: 'Songverlauf' });
}

const at = (daysAgo: number, hour: number, minute: number) => {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  date.setHours(hour, minute, 0, 0);
  return date;
};

test('song history groups by day and shows the time', async ({ page }) => {
  await open(page, ['s1']);
  const older = at(5, 9, 5);
  const yesterday = at(1, 23, 10);
  await seedHistory(page, [
    { title: 'Heute-Titel', station: 'Testfunk Rock', heardAt: Date.now(), stationId: 's2' },
    { title: 'Gestern-Titel', station: 'Testfunk Rock', heardAt: yesterday.getTime() },
    { title: 'Alter Titel', station: 'Testfunk Rock', heardAt: older.getTime() },
  ]);
  const history = await showHistory(page);
  const headings = history.getByRole('heading');
  const full = await page.evaluate(
    (time) => new Intl.DateTimeFormat('de-DE', { dateStyle: 'full' }).format(time),
    older.getTime(),
  );
  await expect(headings).toHaveText(['Heute', 'Gestern', full]);
  const clock = (date: Date) =>
    new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' }).format(date);
  await expect(history.locator('time').nth(1)).toHaveText(clock(yesterday));
  await expect(history.locator('time').nth(2)).toHaveText(clock(older));
  expect(
    await history
      .locator('time')
      .nth(2)
      .evaluate((el) => getComputedStyle(el).fontVariantNumeric),
  ).toContain('tabular-nums');
});

test('a song row plays its station', async ({ page }) => {
  await open(page, ['s1']);
  const player = page.getByRole('region', { name: 'Player' });
  await page.getByRole('button', { name: 'Beispielwelle Pop abspielen' }).click();
  await expect(player.getByRole('button', { name: 'Stopp' })).toBeVisible();
  await player.getByRole('button', { name: 'Stopp' }).click();
  await seedHistory(page, [
    { title, station: 'Beispielwelle Pop', heardAt: Date.now(), stationId: 's1' },
    // Not in the favourites or the recent list: looked up in the directory by its id.
    {
      title: 'Zweiter Titel',
      station: 'Testfunk Rock',
      heardAt: Date.now() - 1000,
      stationId: 's2',
    },
  ]);
  const history = await showHistory(page);
  await history.getByRole('button', { name: /^Abspielen: Beispiel-Interpret/ }).click();
  await expect(player.getByRole('button', { name: 'Stopp' })).toBeVisible();
  await expect(player.getByText('Beispielwelle Pop').first()).toBeVisible();
  await history.getByRole('button', { name: /^Abspielen: Zweiter Titel/ }).click();
  await expect(player.getByText('Testfunk Rock').first()).toBeVisible();
});

// One test per row: the notice stays for a while, so a shared page could show the one of an earlier row.
for (const [name, stationId] of [
  ['Ohne Kennung', undefined],
  ['Eigener Sender', 'custom:abc'],
  ['Unbekannter Sender', 'gibt-es-nicht'],
] as const)
  test(`the row "${name}" says the station is gone and never plays`, async ({ page }) => {
    await open(page, ['s1']);
    await seedHistory(page, [{ title: name, station: 'Weg', heardAt: Date.now(), stationId }]);
    const history = await showHistory(page);
    const player = page.getByRole('region', { name: 'Player' });
    await history.getByRole('button', { name: new RegExp(`^Abspielen: ${name}`) }).click();
    // The notice only appears once the lookup (if any) has finished, so nothing can start later.
    await expect(page.getByRole('status').getByText('Sender nicht mehr verfügbar')).toBeVisible();
    await expect(player.getByRole('button', { name: 'Stopp' })).toHaveCount(0);
    await expect(player.getByRole('button', { name: 'Abspielen', exact: true })).toBeDisabled();
  });

test('liked songs are one list in like order, and focus stays in place after unliking', async ({
  page,
}) => {
  await open(page, ['s1']);
  const entry = (name: string, daysAgo: number) => ({
    title: name,
    station: 'Testfunk Rock',
    heardAt: at(daysAgo, 12, 0).getTime(),
    stationId: 's2',
  });
  // Newest like first; the heard days are not in order.
  await page.evaluate(
    (list) => localStorage.setItem('sysradio:likedSongs', JSON.stringify(list)),
    [entry('Eins', 1), entry('Zwei', 0), entry('Drei', 7), entry('Vier', 3)],
  );
  await page.reload();
  await page.getByRole('button', { name: 'Lieblingssongs' }).click();
  const likes = page.getByRole('list', { name: 'Lieblingssongs' });
  await expect(likes.getByRole('heading')).toHaveCount(0);
  await expect(likes.locator('strong')).toHaveText(['Eins', 'Zwei', 'Drei', 'Vier']);
  await likes.getByRole('button', { name: /Zwei als Lieblingssong markieren/ }).click();
  await expect(likes.locator('strong')).toHaveText(['Eins', 'Drei', 'Vier']);
  await expect(
    likes.getByRole('button', { name: /Drei als Lieblingssong markieren/ }),
  ).toBeFocused();
  await likes.getByRole('button', { name: /Vier als Lieblingssong markieren/ }).click();
  await expect(
    likes.getByRole('button', { name: /Drei als Lieblingssong markieren/ }),
  ).toBeFocused();
});

test('a logo that does not load shows the placeholder, never a broken image', async ({ page }) => {
  await open(page, ['s1']);
  await seedHistory(page, [
    {
      title: 'Kaputtes Logo',
      station: 'Testfunk Rock',
      heardAt: Date.now(),
      stationId: 's2',
      favicon: 'sample-logos/gibt-es-nicht.png',
    },
  ]);
  const history = await showHistory(page);
  const logo = history.locator('.play .logo');
  // The first load fails at once; the second try follows after a few seconds. In between and
  // afterwards the placeholder icon shows.
  await expect(logo.locator('svg')).toBeVisible();
  await expect(logo.locator('img')).toHaveCount(0);
  await page.waitForTimeout(3500);
  await expect(logo.locator('svg')).toBeVisible();
  await expect(logo.locator('img')).toHaveCount(0);
});

test('heart pill in the sleeve likes the current song', async ({ page }) => {
  await open(page, ['s1']);
  const player = page.getByRole('region', { name: 'Player' });
  const heart = player.getByRole('button', { name: /als Lieblingssong markieren/ });
  await expect(heart).toHaveCount(0);
  await page.getByRole('button', { name: 'Beispielwelle Pop abspielen' }).click();
  await expect(heart).toBeVisible();
  await expect(heart).toHaveAttribute('aria-pressed', 'false');
  await heart.click();
  await expect(heart).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Lieblingssongs' }).click();
  await expect(page.getByRole('list', { name: 'Lieblingssongs' }).getByText(title)).toBeVisible();
  await player.getByRole('button', { name: 'Stopp' }).click();
  await expect(heart).toHaveCount(0);
});

test.describe('tv', () => {
  test.use({ viewport: { width: 960, height: 540 } });

  test('tv hides the song search and the list works with the d-pad', async ({ page }) => {
    await open(page, ['s1'], {}, '/?simulate=tv');
    await seedHistory(page, [
      { title: 'Erster', station: 'Testfunk Rock', heardAt: Date.now(), stationId: 's2' },
      { title: 'Zweiter', station: 'Testfunk Rock', heardAt: Date.now() - 1000, stationId: 's2' },
    ]);
    const history = await showHistory(page);
    await expect(history.getByRole('button', { name: /suchen$/ })).toHaveCount(0);
    const first = history.getByRole('button', { name: /^Abspielen: Erster/ });
    const second = history.getByRole('button', { name: /^Abspielen: Zweiter/ });
    await first.focus();
    await page.keyboard.press('ArrowDown');
    await expect(second).toBeFocused();
    await page.keyboard.press('ArrowRight');
    const heart = history.getByRole('button', { name: /Zweiter als Lieblingssong markieren/ });
    await expect(heart).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(heart).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('region', { name: 'Player' }).getByRole('button', { name: /Stopp/ }),
    ).toBeVisible();
  });
});

test.describe('tv, going up', () => {
  test.use({ viewport: { width: 960, height: 540 } });

  test('up from the first song row reaches the switch, the clear button and the tabs', async ({
    page,
  }) => {
    await open(page, ['s1'], {}, '/?simulate=tv');
    await seedHistory(page, [
      { title: 'Erster', station: 'Testfunk Rock', heardAt: Date.now(), stationId: 's2' },
    ]);
    const history = await showHistory(page);
    const notBody = () =>
      page.evaluate(() => document.activeElement !== document.body && !!document.activeElement);
    await history.getByRole('button', { name: /^Abspielen: Erster/ }).focus();
    await page.keyboard.press('ArrowUp');
    expect(await notBody()).toBe(true);
    const clear = page.getByRole('button', { name: 'Songverlauf leeren' });
    const switchBtn = page.getByRole('button', { name: 'Songverlauf', exact: true });
    await expect(page.locator('.toolbar :focus')).toHaveCount(1);
    // The switch and the clear button are both reachable.
    await switchBtn.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('button', { name: 'Sender', exact: true })).not.toBeFocused();
    await clear.focus();
    await page.keyboard.press('ArrowUp');
    expect(await notBody()).toBe(true);
    await expect(page.locator('.tabs :focus')).toHaveCount(1);
    await page.keyboard.press('ArrowDown');
    expect(await notBody()).toBe(true);
  });
});

test('a 200 character title never scrolls the page sideways at 320 px', async ({ page }) => {
  await open(page, ['s1'], {}, '/?simulate=phone');
  await page.setViewportSize({ width: 320, height: 640 });
  const long = 'Ä'.repeat(100) + ' ' + 'W'.repeat(99);
  await seedHistory(page, [
    { title: long, station: 'Sendername '.repeat(8), heardAt: Date.now(), stationId: 's1' },
  ]);
  const history = await showHistory(page);
  await expect(history.getByText(long)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
