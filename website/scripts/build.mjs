// Writes the generated files into public/assets: tokens.css, icon.svg and the screenshots (img/ is emptied first).
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { render } from '../../scripts/tokens.mjs';

const SCREENSHOTS = [
  'search-dark.png',
  'favorites-dark.png',
  'favorites-light.png',
  'song-history-dark.png',
  'stage-dark.png',
  'tv-dark.png',
  'phone-dark.png',
  'floating-player.png',
  'equalizer-dark.png',
  'banner.png',
];

export function build() {
  const root = new URL('../../', import.meta.url);
  const assets = new URL('website/public/assets/', root);
  const img = new URL('img/', assets);
  // Start empty so a stray file dropped into img/ is never deployed.
  rmSync(fileURLToPath(img), { recursive: true, force: true });
  mkdirSync(fileURLToPath(img), { recursive: true });

  const tokens = JSON.parse(readFileSync(new URL('brand/tokens.json', root), 'utf8'));
  writeFileSync(new URL('tokens.css', assets), render(tokens));
  copyFileSync(new URL('brand/icon.svg', root), new URL('icon.svg', assets));
  for (const name of SCREENSHOTS) {
    copyFileSync(new URL(`docs/screenshots/${name}`, root), new URL(name, img));
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  build();
  console.log('website/public/assets: tokens.css, icon.svg and img/ written');
}
