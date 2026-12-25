import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const PAGES = [
  { name: 'home', path: '/', status: 200 },
  { name: 'privacy', path: '/privacy/', status: 200 },
  { name: 'imprint', path: '/imprint/', status: 200 },
  { name: 'not-found', path: '/404-test', status: 404 },
];
const SCHEMES = ['light', 'dark'] as const;
const WIDTHS = [320, 390, 1280];
const LOCAL_HOSTS = ['127.0.0.1', 'localhost'];
const MACOS_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15';
const CHROMEOS_UA =
  'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

for (const scheme of SCHEMES) {
  test.describe(`${scheme} scheme`, () => {
    test.use({ colorScheme: scheme });

    for (const p of PAGES) {
      test(`axe has no violations on ${p.name}`, async ({ page }) => {
        const response = await page.goto(p.path);
        expect(response?.status()).toBe(p.status);
        await expect(page.locator('h1')).toBeVisible();
        const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
        expect(results.violations).toEqual([]);
      });
    }

    for (const p of PAGES) {
      for (const width of WIDTHS) {
        test(`screenshot ${p.name} at ${width} px`, async ({ page }) => {
          await page.setViewportSize({ width, height: 800 });
          await page.goto(p.path);
          await expect(page.locator('h1')).toBeVisible();
          const dir = join(process.cwd(), 'test-results', 'website');
          mkdirSync(dir, { recursive: true });
          await page.screenshot({
            path: join(dir, `${p.name}-${width}-${scheme}.png`),
            fullPage: true,
            animations: 'disabled',
          });
        });
      }
    }
  });
}

for (const p of PAGES) {
  test(`no horizontal scroll at 320 px on ${p.name}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto(p.path);
    const widths = await page.evaluate(() => ({
      html: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
      inner: window.innerWidth,
    }));
    expect(widths.html).toBeLessThanOrEqual(widths.inner);
    expect(widths.body).toBeLessThanOrEqual(widths.inner);
  });
}

test('404 page answers with status 404 and its heading', async ({ page }) => {
  const response = await page.goto('/404-test');
  expect(response?.status()).toBe(404);
  await expect(page.locator('h1')).toHaveText(/\S/);
});

test('loads nothing from other hosts', async ({ page }) => {
  const foreign: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (['http:', 'https:'].includes(url.protocol) && !LOCAL_HOSTS.includes(url.hostname)) {
      foreign.push(request.url());
    }
  });
  for (const p of PAGES) {
    await page.goto(p.path);
    await page.waitForLoadState('networkidle');
    // Lazy images only load once they are near the viewport.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForLoadState('networkidle');
  }
  expect(foreign).toEqual([]);
});

for (const p of PAGES) {
  test(`no CSP violation on ${p.name}`, async ({ page }) => {
    await page.addInitScript(() => {
      const violations: string[] = [];
      (window as unknown as { __csp: string[] }).__csp = violations;
      document.addEventListener('securitypolicyviolation', (event) => {
        violations.push(`${event.violatedDirective}: ${event.blockedURI}`);
      });
    });
    await page.goto(p.path);
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForLoadState('networkidle');
    expect(await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp)).toEqual([]);
  });
}

test.describe('hero button', () => {
  test.describe('macOS', () => {
    test.use({ userAgent: MACOS_UA });
    test('follows the platform: macOS', async ({ page }) => {
      await page.goto('/');
      const button = page.locator('#hero-download');
      await expect(button).toHaveAttribute('href', '/download/macos');
      await expect(button).toContainText('macOS');
    });
  });

  test.describe('ChromeOS', () => {
    test.use({ userAgent: CHROMEOS_UA });
    test('falls back to the download section', async ({ page }) => {
      await page.goto('/');
      await expect(page.locator('#hero-download')).toHaveAttribute('href', '#download');
    });
  });

  test.describe('no JavaScript', () => {
    test.use({ javaScriptEnabled: false });
    test('falls back to the download section', async ({ page }) => {
      await page.goto('/');
      await expect(page.locator('#hero-download')).toHaveAttribute('href', '#download');
    });
  });
});

test('shows the version', async ({ page }) => {
  await page.goto('/');
  const versions = page.locator('[data-version]');
  expect(await versions.count()).toBeGreaterThan(0);
  for (const text of await versions.allTextContents()) {
    expect(text).toContain('1.3.0');
  }
});

test('keyboard reaches the download button first after the skip link', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Tab');
  const skip = page.locator('a[href="#main"]');
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('#hero-download')).toBeFocused();
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  for (const p of PAGES) {
    test(`runs no animation on ${p.name}`, async ({ page }) => {
      await page.goto(p.path);
      await page.waitForLoadState('load');
      expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(300);
      expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
    });
  }
});
