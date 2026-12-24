import { mkdirSync, readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { open } from './helpers';
import {
  NOW_PLAYING,
  SHOWCASE_SONGS,
  bundledShowcase,
  serveShowcaseLogos,
  showcaseFromFile,
  showcaseLogo,
  showcaseStorage,
  type Showcase,
} from './showcase';

/**
 * Screenshots and the banner for the README (English UI) → docs/screenshots/, and the images for
 * the Amazon Appstore listing → dist/amazon/ (not committed):
 * `SCREENS=1 sh scripts/e2e-docker.sh e2e/readme-shots.spec.ts`. They show the showcase stations of
 * e2e/showcase.ts, not the plain sample stations of the functional tests. The Amazon images can use
 * another station set: `SHOWCASE_FILE=<set.json>` (format in `showcaseFromFile`); the README
 * images always keep the bundled one.
 */
test.use({ locale: 'en-US' });

const dir = 'docs/screenshots';
const ROCK = {
  enabled: true,
  presetId: 'rock',
  gains: [5, 4, 2, -1, -2, -1, 2, 4, 5, 5],
  custom: [],
};

test('readme screenshots and banner', async ({ page, context, browser }) => {
  await serveShowcaseLogos(context);
  await page.setViewportSize({ width: 400, height: 640 });
  for (const scheme of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await open(
      page,
      ['s1', 's2', 's4', 's9', 's6'],
      { language: 'en', eq: ROCK },
      '/',
      showcaseStorage(),
    );
    await page.getByRole('button', { name: 'Play Hochofen Rock' }).click();
    await page.getByText(NOW_PLAYING).first().waitFor();
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${dir}/favorites-${scheme}.png` });
    if (scheme === 'dark') {
      await page.getByRole('tab', { name: 'Equalizer' }).click();
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${dir}/equalizer-dark.png` });
      await page.getByRole('tab', { name: 'Search' }).click();
      await page.getByText('Filters', { exact: true }).click();
      await page.getByLabel('Country or region').selectOption({ label: 'Latin America' });
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${dir}/search-dark.png` });
      await page.getByRole('tab', { name: 'Settings' }).click();
      await page
        .getByRole('heading', { name: 'Keyboard shortcuts' })
        .evaluate((h) => h.scrollIntoView({ block: 'start' }));
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${dir}/shortcuts-dark.png` });
    }
  }
  const mini = await context.newPage();
  await mini.emulateMedia({ colorScheme: 'dark' });
  await mini.setViewportSize({ width: 420, height: 104 });
  await mini.goto('/mini.html');
  // The pop station announces its own title.
  const popTitle = 'Neon Orchard – Glow';
  await page.evaluate(
    (t) => localStorage.setItem('sysradio:fake-title', JSON.stringify(t)),
    popTitle,
  );
  await page.getByRole('button', { name: 'Play Seeblick 97.4' }).click();
  await mini.getByText(popTitle).waitFor();
  await mini.waitForTimeout(900);
  await mini.screenshot({ path: `${dir}/floating-player.png` });

  // Banner: brand gradient, icon, name, tagline and floating screenshots (1280 × 640).
  const img = (file: string) => `data:image/png;base64,${readFileSync(file).toString('base64')}`;
  const icon = `data:image/svg+xml;base64,${readFileSync('brand/icon.svg').toString('base64')}`;
  const banner = await browser.newPage({ viewport: { width: 1280, height: 640 } });
  await banner.setContent(`<!doctype html><html><head><style>
    * { box-sizing: border-box; margin: 0; }
    body { width: 1280px; height: 640px; overflow: hidden; font-family: system-ui, "Segoe UI", sans-serif; color: #fff;
      background: radial-gradient(circle at 78% 20%, #6d5cf0 0%, transparent 45%), linear-gradient(135deg, #120b3d 0%, #2a1d8f 55%, #4a36cc 100%); }
    .bars { position: absolute; inset: auto 0 0 0; height: 150px; display: flex; align-items: flex-end; gap: 10px; padding: 0 24px; opacity: .28; }
    .bars span { flex: 1; border-radius: 6px 6px 0 0; background: linear-gradient(to top, #67e8f9, #c4b5fd); }
    .text { position: absolute; left: 72px; top: 140px; width: 600px; }
    .brand { display: flex; align-items: center; gap: 22px; }
    .brand img { width: 96px; height: 96px; border-radius: 22px; box-shadow: 0 12px 40px rgba(0,0,0,.35); }
    h1 { font-size: 76px; font-weight: 800; letter-spacing: -0.03em; }
    p.tag { margin-top: 26px; font-size: 32px; font-weight: 600; line-height: 1.25; }
    p.sub { margin-top: 18px; font-size: 19px; color: #d6d0ff; line-height: 1.45; }
    .shot { position: absolute; border-radius: 18px; box-shadow: 0 30px 70px rgba(5,2,30,.55); border: 1px solid rgba(255,255,255,.15); }
    .main { right: 230px; top: 60px; width: 330px; transform: rotate(-4deg); }
    .eq { right: 40px; top: 120px; width: 300px; transform: rotate(5deg); }
    .mini { right: 120px; bottom: 46px; width: 420px; border-radius: 14px; transform: rotate(-1deg); }
  </style></head><body>
    <div class="bars">${Array.from({ length: 48 }, (_, i) => `<span style="height:${30 + Math.round(70 * Math.abs(Math.sin(i * 0.7) * Math.cos(i * 0.23)))}%"></span>`).join('')}</div>
    <div class="text">
      <div class="brand"><img src="${icon}" alt=""><h1>SysRadio</h1></div>
      <p class="tag">Internet radio for your desktop.<br>Beautiful, fast, private.</p>
      <p class="sub">Tens of thousands of stations · equalizer · live titles<br>Floating player · Windows and macOS · free and open source</p>
    </div>
    <img class="shot eq" src="${img(`${dir}/equalizer-dark.png`)}" alt="">
    <img class="shot main" src="${img(`${dir}/favorites-dark.png`)}" alt="">
    <img class="shot mini" src="${img(`${dir}/floating-player.png`)}" alt="">
  </body></html>`);
  await banner.waitForTimeout(300);
  await banner.screenshot({ path: `${dir}/banner.png` });
});

// TV launcher banner (Android TV, Fire TV): 320 × 180 px as an xhdpi drawable, the same world as
// the README banner (hero gradient, faint spectrum, icon and name), legible from the sofa.
test('tv banner', async ({ browser }) => {
  const icon = tileIcon();
  const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
  await page.setContent(`<!doctype html><html><head><style>
    * { box-sizing: border-box; margin: 0; }
    body { width: 320px; height: 180px; overflow: hidden; font-family: system-ui, "Segoe UI", sans-serif; color: #fff;
      background: radial-gradient(circle at 85% 10%, #6d5cf0 0%, transparent 55%), linear-gradient(135deg, #120b3d 0%, #2a1d8f 55%, #4a36cc 100%); }
    .bars { position: absolute; inset: auto 0 0 0; height: 46px; display: flex; align-items: flex-end; gap: 4px; padding: 0 10px; opacity: .3; }
    .bars span { flex: 1; border-radius: 3px 3px 0 0; background: linear-gradient(to top, #67e8f9, #c4b5fd); }
    .brand { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: 10px; padding-bottom: 16px; }
    .brand img { width: 96px; height: 96px; }
    h1 { font-size: 42px; font-weight: 800; letter-spacing: -0.03em; }
  </style></head><body>
    <div class="bars">${Array.from({ length: 24 }, (_, i) => `<span style="height:${30 + Math.round(70 * Math.abs(Math.sin(i * 0.7) * Math.cos(i * 0.23)))}%"></span>`).join('')}</div>
    <div class="brand"><img src="${icon}" alt=""><h1>SysRadio</h1></div>
  </body></html>`);
  await page.waitForTimeout(200);
  // Icon and name stay clear of the edges (launchers round and crop the banner).
  const content = await page.locator('.brand').evaluate((el) => {
    const r = [...el.children].map((c) => c.getBoundingClientRect());
    return { left: Math.min(...r.map((b) => b.left)), right: Math.max(...r.map((b) => b.right)) };
  });
  expect(content.left).toBeGreaterThanOrEqual(12);
  expect(content.right).toBeLessThanOrEqual(320 - 12);
  await page.screenshot({
    path: 'src-tauri/gen/android/app/src/main/res/drawable-xhdpi/banner.png',
  });
});

/**
 * Writes a song history and some liked songs and lets the sample station announce another title,
 * then reloads (the stored data of a regular user).
 */
async function seedSongs(page: Page, songs = SHOWCASE_SONGS, title = NOW_PLAYING) {
  await page.evaluate(
    ({ songs, title }) => {
      localStorage.setItem('sysradio:fake-title', JSON.stringify(title));
      const now = Date.now();
      const history = songs.map((s) => ({
        title: s.title,
        station: s.station,
        heardAt: now - s.ago * 60_000,
        stationId: s.id,
        favicon: s.favicon,
      }));
      localStorage.setItem('sysradio:songHistory', JSON.stringify(history));
      localStorage.setItem(
        'sysradio:likedSongs',
        JSON.stringify([history[1], history[4]].map((h) => ({ ...h }))),
      );
    },
    { songs, title },
  );
  await page.reload();
}

const FAVORITES = ['s1', 's2', 's3', 's5', 's6', 's7', 's9'];
/**
 * The brand icon for launcher tiles (TV banner, Amazon tile): the same square, but the station
 * dot and waves scaled up around the centre, so the symbol still reads on a small home-screen
 * tile. The launcher and store icons keep brand/icon.svg as it is.
 */
const tileIcon = () => {
  const svg = readFileSync('brand/icon.svg').toString();
  const glyph = svg.indexOf('<g fill="none"');
  const end = svg.lastIndexOf('</svg>');
  if (glyph < 0 || end < 0) throw new Error('brand/icon.svg: glyph group not found');
  const scaled = `${svg.slice(0, glyph)}<g transform="translate(512 512) scale(1.12) translate(-512 -512)">${svg.slice(glyph, end)}</g></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(scaled).toString('base64')}`;
};
const spectrum = (n: number) =>
  Array.from(
    { length: n },
    (_, i) =>
      `<span style="height:${30 + Math.round(70 * Math.abs(Math.sin(i * 0.7) * Math.cos(i * 0.23)))}%"></span>`,
  ).join('');

// The new look: the stage, the song history, a phone and the TV for the README.
test('readme screenshots: stage, song history, phone and TV', async ({ page, context }) => {
  await serveShowcaseLogos(context);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 400, height: 640 });
  await page.clock.install({ time: new Date(2026, 11, 14, 21, 41) });
  await open(page, ['s1', 's2', 's4', 's9', 's6'], { language: 'en' }, '/', showcaseStorage());
  await seedSongs(page);
  await page.getByRole('button', { name: 'Play Hochofen Rock' }).click();
  await page.getByText(NOW_PLAYING).first().waitFor();
  await page.getByRole('tab', { name: 'History' }).click();
  await page.getByRole('button', { name: 'Song history', exact: true }).click();
  await page.getByRole('list', { name: 'Song history' }).waitFor();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${dir}/song-history-dark.png` });

  // The stage on a desktop window, opened from the player.
  const stage = await context.newPage();
  await stage.emulateMedia({ colorScheme: 'dark' });
  await stage.setViewportSize({ width: 960, height: 540 });
  await stage.clock.install({ time: new Date(2026, 11, 14, 21, 41) });
  await open(stage, ['s1', 's2'], { language: 'en', lastStationId: 's2' }, '/', showcaseStorage());
  await seedSongs(stage);
  await stage.getByRole('button', { name: 'Play Hochofen Rock' }).click();
  await stage.getByText(NOW_PLAYING).first().waitFor();
  await stage.getByRole('button', { name: 'Open stage' }).click();
  await stage.getByTestId('stage').waitFor();
  await stage.waitForTimeout(2000);
  await stage.screenshot({ path: `${dir}/stage-dark.png` });

  // A phone.
  const phone = await context.newPage();
  await phone.emulateMedia({ colorScheme: 'dark' });
  await phone.setViewportSize({ width: 412, height: 860 });
  await open(phone, FAVORITES, { language: 'en' }, '/?simulate=phone', showcaseStorage());
  await seedSongs(phone);
  await phone.getByRole('button', { name: 'Play Hochofen Rock' }).click();
  await phone.getByText(NOW_PLAYING).first().waitFor();
  await phone.waitForTimeout(900);
  await phone.screenshot({ path: `${dir}/phone-dark.png` });

  // The TV at the size of its CSS viewport.
  const tv = await context.newPage();
  await tv.emulateMedia({ colorScheme: 'dark' });
  await tv.setViewportSize({ width: 960, height: 540 });
  await open(
    tv,
    FAVORITES,
    { language: 'en', lastStationId: 's2' },
    '/?simulate=tv',
    showcaseStorage(),
  );
  await seedSongs(tv);
  await tv.keyboard.press('Enter');
  await tv.getByText(NOW_PLAYING).first().waitFor();
  await tv.waitForTimeout(900);
  await tv.screenshot({ path: `${dir}/tv-dark.png` });
});

/** Safe areas of the Amazon images, centred (the Appstore crops and overlays outside them). */
function safeArea(width: number, height: number, safeW: number, safeH: number) {
  return {
    left: (width - safeW) / 2,
    top: (height - safeH) / 2,
    right: (width + safeW) / 2,
    bottom: (height + safeH) / 2,
  };
}

// Images for the Amazon Appstore listing → dist/amazon/ (not committed). The screenshots are
// the TV UI at 960 × 540 CSS pixels rendered at device scale 2, so the TV font scale matches the
// real device at 1920 × 1080.
test('amazon listing images', async ({ browser }) => {
  test.setTimeout(150_000);
  const show: Showcase = process.env.SHOWCASE_FILE
    ? showcaseFromFile(process.env.SHOWCASE_FILE)
    : bundledShowcase();
  const out = 'dist/amazon';
  mkdirSync(out, { recursive: true });
  const base = { baseURL: 'http://localhost:4173', locale: 'en-DE', colorScheme: 'dark' } as const; // English, with Germany as the region

  // Launcher artwork: the world of the TV banner (gradient, faint spectrum, icon and name). No
  // tagline: the home screen shows the tile at about a quarter of this size, where it would be
  // too small to read and would only take room from the icon.
  const art = await browser.newContext({ ...base, viewport: { width: 1280, height: 720 } });
  const icon = await art.newPage();
  await icon.setContent(`<!doctype html><html><head><style>
    * { box-sizing: border-box; margin: 0; }
    body { width: 1280px; height: 720px; overflow: hidden; font-family: system-ui, "Segoe UI", sans-serif; color: #fff;
      background: radial-gradient(circle at 85% 10%, #6d5cf0 0%, transparent 55%), linear-gradient(135deg, #120b3d 0%, #2a1d8f 55%, #4a36cc 100%); }
    .bars { position: absolute; inset: auto 0 0 0; height: 190px; display: flex; align-items: flex-end; gap: 14px; padding: 0 30px; opacity: .3; }
    .bars span { flex: 1; border-radius: 8px 8px 0 0; background: linear-gradient(to top, #67e8f9, #c4b5fd); }
    .motif { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); display: flex; align-items: center; gap: 34px; }
    .motif img { width: 320px; height: 320px; }
    h1 { font-size: 132px; font-weight: 800; letter-spacing: -0.03em; line-height: 1; }
  </style></head><body>
    <div class="bars">${spectrum(48)}</div>
    <div class="motif"><img src="${tileIcon()}" alt=""><h1>SysRadio</h1></div>
  </body></html>`);
  await icon.waitForTimeout(200);
  const box = (await icon.locator('.motif').boundingBox())!;
  const safe = safeArea(1280, 720, 882, 448);
  expect(box.x).toBeGreaterThanOrEqual(safe.left);
  expect(box.y).toBeGreaterThanOrEqual(safe.top);
  expect(box.x + box.width).toBeLessThanOrEqual(safe.right);
  expect(box.y + box.height).toBeLessThanOrEqual(safe.bottom);
  await icon.screenshot({ path: `${out}/icon-1280x720.png` });

  // Background: a calm row of sleeves (cover tiles), larger in the middle, inside 1214 × 830.
  const bg = await art.newPage();
  await bg.setViewportSize({ width: 1920, height: 1080 });
  // Always the bundled artwork: hand-built art, not a screenshot of the app, so no station logo
  // of another set is cropped or scaled outside the app's own display.
  const tiles = [
    { id: 's6', size: 180, opacity: 0.5 },
    { id: 's1', size: 220, opacity: 0.75 },
    { id: 's2', size: 280, opacity: 1 },
    { id: 's7', size: 220, opacity: 0.75 },
    { id: 's9', size: 180, opacity: 0.5 },
  ];
  await bg.setContent(`<!doctype html><html><head><style>
    * { box-sizing: border-box; margin: 0; }
    body { width: 1920px; height: 1080px; overflow: hidden;
      background: radial-gradient(circle at 50% 42%, #3a2aa8 0%, transparent 60%), linear-gradient(160deg, #120b3d 0%, #1e1568 60%, #2a1d8f 100%); }
    .bars { position: absolute; inset: auto 0 0 0; height: 230px; display: flex; align-items: flex-end; gap: 16px; padding: 0 40px; opacity: .16; }
    .bars span { flex: 1; border-radius: 8px 8px 0 0; background: linear-gradient(to top, #67e8f9, #c4b5fd); }
    .row { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); display: flex; align-items: center; gap: 32px; }
    .row img { border-radius: 26px; display: block; }
  </style></head><body>
    <div class="bars">${spectrum(60)}</div>
    <div class="row">${tiles.map((t) => `<img src="${showcaseLogo(t.id)}" width="${t.size}" height="${t.size}" style="opacity:${t.opacity}" alt="">`).join('')}</div>
  </body></html>`);
  await bg.waitForTimeout(300);
  const rowBox = (await bg.locator('.row').boundingBox())!;
  const bgSafe = safeArea(1920, 1080, 1214, 830);
  expect(rowBox.x).toBeGreaterThanOrEqual(bgSafe.left);
  expect(rowBox.x + rowBox.width).toBeLessThanOrEqual(bgSafe.right);
  expect(rowBox.y).toBeGreaterThanOrEqual(bgSafe.top);
  expect(rowBox.y + rowBox.height).toBeLessThanOrEqual(bgSafe.bottom);
  await bg.screenshot({ path: `${out}/background-1920x1080.png` });
  await art.close();

  // Store icons: the brand square filled to the edge, nothing transparent.
  for (const size of [114, 512]) {
    const ctx = await browser.newContext({ viewport: { width: size, height: size } });
    const page = await ctx.newPage();
    const svg = readFileSync('brand/icon.svg')
      .toString()
      .replace('viewBox="0 0 1024 1024"', 'viewBox="32 32 960 960"');
    await page.setContent(
      `<!doctype html><body style="margin:0;background:#4a36cc"><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" width="${size}" height="${size}" style="display:block" alt="">`,
    );
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${out}/icon-${size}.png` });
    await ctx.close();
  }

  // The TV screenshots.
  const ctx = await browser.newContext({
    ...base,
    viewport: { width: 960, height: 540 },
    deviceScaleFactor: 2,
  });
  await show.serveLogos(ctx);
  const tv = await ctx.newPage();
  await tv.clock.install({ time: new Date(2026, 11, 14, 21, 36) });
  await open(
    tv,
    FAVORITES,
    { language: 'en', lastStationId: 's2' },
    '/?simulate=store',
    show.storage(),
  );
  await seedSongs(tv, show.songs, show.nowPlaying);
  // The remote's way: the D-pad moves the focus down until it reaches the element named `prefix`.
  const focusDown = async (prefix: string, presses: number) => {
    for (let i = 0; i <= presses; i++) {
      const label = await tv.locator(':focus').getAttribute('aria-label');
      if (label?.startsWith(prefix)) return;
      if (i < presses) await tv.keyboard.press('ArrowDown');
    }
    throw new Error(`the D-pad did not reach "${prefix}"`);
  };
  const shot = async (n: number) => {
    await show.expectLogos(tv);
    await tv.screenshot({ path: `${out}/screenshot-${n}-1920x1080.png` });
  };

  // 1. The band with the cover shelf.
  await expect(tv.locator(':focus')).toHaveAttribute('aria-label', 'Play');
  await tv.keyboard.press('Enter');
  await tv.getByText(show.nowPlaying).first().waitFor();
  await tv.waitForTimeout(1200);
  await shot(1);
  // 2. Search.
  await tv.getByRole('tab', { name: 'Search' }).click();
  await tv.mouse.move(1, 1);
  await tv.waitForTimeout(1500);
  // The D-pad walks down to the first result (popular in Germany, the region of the locale),
  // which scrolls the filters out of the way.
  const first = show.stations.find((s) => s.countryCode === 'DE')!;
  await focusDown(`Play ${first.name}`, 12);
  // The D-pad scrolls only as far as the focused row needs, which cuts the search field in half:
  // bring the whole field back above the chips, as long as the focused result stays in view.
  await tv.locator('#search-name').evaluate((input) => {
    const row = input.parentElement!;
    let pane = row.parentElement;
    while (pane && !/auto|scroll/.test(getComputedStyle(pane).overflowY)) pane = pane.parentElement;
    if (!pane) throw new Error('no scrolling pane around the search field');
    pane.scrollTop += row.getBoundingClientRect().top - pane.getBoundingClientRect().top - 8;
  });
  const focused = (await tv.locator(':focus').boundingBox())!;
  expect(focused.y + focused.height).toBeLessThanOrEqual(540);
  await tv.waitForTimeout(600);
  await shot(2);
  // 3. Song history, one row focused.
  await tv.getByRole('tab', { name: 'History' }).click();
  await tv.getByRole('button', { name: 'Song history', exact: true }).click();
  await tv.getByRole('list', { name: 'Song history' }).waitFor();
  // The remote's way: the mouse is away, the D-pad moves the focus to the first row.
  await tv.mouse.move(1, 1);
  await focusDown(`Play: ${show.nowPlaying} (`, 6);
  await tv.waitForTimeout(600);
  await shot(3);
  // 4. Settings.
  await tv.getByRole('tab', { name: 'Settings' }).click();
  await tv.evaluate(() =>
    document.querySelectorAll('*').forEach((el) => {
      if (el.scrollTop > 0) el.scrollTop = 0;
    }),
  );
  await tv.mouse.move(1, 1);
  await tv.waitForTimeout(600);
  await shot(4);
  // 5. The stage, after the idle time.
  await tv.getByRole('tab', { name: 'Favorites' }).click();
  await tv.clock.fastForward('05:10');
  await tv.getByTestId('stage').waitFor();
  await tv.waitForTimeout(2500);
  await shot(5);
  await ctx.close();
});
