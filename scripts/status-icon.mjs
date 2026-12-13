// Renders the notification small icon (station dot with two waves, white on transparent) as PNGs
// for every density, so Android resolves `ic_stat_sysradio` to a bitmap on all API levels (some
// system UIs cannot decode the vector). Geometry is brand/icon.svg fitted into the 20 dp live
// area of a 24 dp status bar icon. Run on the host; the rendering happens in the Playwright
// image, so no Chrome is needed:
//   node scripts/status-icon.mjs
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const res = join(root, 'plugins/media/android/src/main/res');
const DENSITIES = { mdpi: 24, hdpi: 36, xhdpi: 48, xxhdpi: 72, xxxhdpi: 96 };

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24">
<g transform="translate(-7.845 -7.845) scale(0.03876)">
<path d="M384,384a180,180 0,0 0,0 256M640,384a180,180 0,0 1,0 256M286,286a320,320 0,0 0,0 452M738,286a320,320 0,0 1,0 452" fill="none" stroke="#fff" stroke-width="64" stroke-linecap="round"/>
<path d="M440,512a72,72 0,1 0,144 0a72,72 0,1 0,-144 0z" fill="#fff"/>
</g></svg>`;

if (process.argv[2] === '--render') {
  // Inside the container: /work is the repository, /out receives the PNGs.
  const { chromium } = await import('/work/node_modules/@playwright/test/index.mjs');
  const browser = await chromium.launch();
  for (const [density, px] of Object.entries(DENSITIES)) {
    const page = await browser.newPage({ viewport: { width: px, height: px } });
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}svg{display:block;width:${px}px;height:${px}px}</style>${svg}`,
    );
    await page.screenshot({ path: `/out/${density}.png`, omitBackground: true });
    await page.close();
  }
  await browser.close();
} else {
  const version = JSON.parse(
    readFileSync(join(root, 'node_modules/@playwright/test/package.json'), 'utf8'),
  ).version;
  const out = join(root, 'test-results/status-icon');
  mkdirSync(out, { recursive: true });
  execFileSync(
    'docker',
    [
      'run',
      '--rm',
      '--init',
      '--user',
      `${process.getuid()}:${process.getgid()}`,
      '-e',
      'HOME=/tmp',
      '-v',
      `${root}:/work:ro`,
      '-v',
      `${out}:/out`,
      '-w',
      '/work',
      `mcr.microsoft.com/playwright:v${version}-noble`,
      'node',
      '/work/scripts/status-icon.mjs',
      '--render',
    ],
    { stdio: 'inherit' },
  );
  for (const density of Object.keys(DENSITIES)) {
    const dir = join(res, `drawable-${density}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'ic_stat_sysradio.png'), readFileSync(join(out, `${density}.png`)));
  }
}
