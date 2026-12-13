import { expect, test } from '@playwright/test';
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
  await expect(player.getByRole('button', { name: /zu Favoriten hinzufügen/i })).toHaveAttribute(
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
