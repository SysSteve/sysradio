import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { checkSite } from '../scripts/check.mjs';

const fixtures = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');

const TITLE = 'A long enough title';
const DESCRIPTION = 'A description that is comfortably longer than fifty characters in total.';

/** Builds a valid page; `extra` goes into the body, `head` into the head. */
function page({ head = '', body = '', path = '/' } = {}) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${TITLE}</title>
    <meta name="description" content="${DESCRIPTION}" />
    <link rel="canonical" href="https://sysradio.org${path}" />
    <link rel="stylesheet" href="/assets/site.css" />
    ${head}
  </head>
  <body>
    <a href="#main">Skip to content</a>
    <main id="main" tabindex="-1"><h1>Heading</h1>${body}</main>
  </body>
</html>
`;
}

const NOT_FOUND = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Page not found</title>
    <meta name="description" content="${DESCRIPTION}" />
    <meta name="robots" content="noindex" />
  </head>
  <body>
    <a href="#main">Skip to content</a>
    <main id="main" tabindex="-1"><h1>Not found</h1></main>
  </body>
</html>
`;

const SITEMAP = (paths) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset>${paths
    .map((p) => `<url><loc>https://sysradio.org${p}</loc></url>`)
    .join('')}</urlset>\n`;

/** Writes a site into a temp dir; `files` maps relative path to content. */
function site(files) {
  const dir = mkdtempSync(join(tmpdir(), 'sysradio-check-'));
  const all = {
    'index.html': page(),
    '404.html': NOT_FOUND,
    'sitemap.xml': SITEMAP(['/']),
    'assets/site.css': 'body { color: #000; }',
    ...files,
  };
  for (const [name, content] of Object.entries(all)) {
    if (content === null) continue;
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), content);
  }
  return dir;
}

const has = (messages, text) =>
  assert.ok(
    messages.some((m) => m.includes(text)),
    `expected a message containing "${text}" in:\n${messages.join('\n')}`,
  );

test('accepts a valid site', async () => {
  assert.deepEqual(await checkSite(join(fixtures, 'good')), []);
  assert.deepEqual(await checkSite(site({})), []);
});

test('reports every problem of the broken fixture', async () => {
  const messages = await checkSite(join(fixtures, 'bad'));
  for (const text of [
    'index.html: missing lang="en"',
    'index.html: <title> shorter than 10 characters',
    'index.html: meta description shorter than 50 characters',
    'index.html: no canonical link to https://sysradio.org/',
    'index.html: expected exactly one <h1>, found 2',
    'index.html: missing <main id="main" tabindex="-1">',
    'index.html: missing skip link href="#main"',
    'index.html: foreign host in src: https://cdn.example.com/x.png',
    'index.html: foreign host in link href: https://fonts.example.com/f.css',
    'index.html: inline <script> without src',
    'index.html: style attribute (blocked by the CSP)',
    'index.html: dead link /missing/',
    'index.html: invalid JSON-LD',
    'sitemap.xml: URL https://sysradio.org/ghost/ has no page',
  ]) {
    has(messages, text);
  }
});

test('flags foreign hosts in srcset and CSS url(), but allows external anchors', async () => {
  const dir = site({
    'index.html': page({
      head: '<link rel="icon" href="/assets/site.css" />',
      body: '<img srcset="https://cdn.example.com/a.png 1x" alt="" /><a href="https://github.com/SysSteve/sysradio">Repo</a>',
    }),
    'assets/site.css': '@font-face { src: url(https://fonts.example.com/f.woff2); }',
  });
  const messages = await checkSite(dir);
  has(messages, 'index.html: foreign host in srcset: https://cdn.example.com/a.png');
  has(messages, 'assets/site.css: foreign host in url(): https://fonts.example.com/f.woff2');
  assert.equal(messages.length, 2, messages.join('\n'));
});

test('R1: /download/<key> is valid only for known targets', async () => {
  const messages = await checkSite(
    site({
      'index.html': page({
        body: '<a href="/download/windows">a</a><a href="/download/linux-deb-arm64">b</a><a href="/download/beos">c</a>',
      }),
    }),
  );
  has(messages, 'index.html: dead link /download/beos');
  assert.equal(messages.length, 1, messages.join('\n'));
});

test('R2: 404.html needs noindex but no canonical or sitemap entry', async () => {
  has(
    await checkSite(site({ '404.html': NOT_FOUND.replace(/<meta name="robots"[^>]*>/, '') })),
    '404.html: missing <meta name="robots" content="noindex">',
  );
  assert.deepEqual(await checkSite(site({})), []);
});

test('anchors must point to an existing id on the target page', async () => {
  const messages = await checkSite(
    site({
      'index.html': page({
        body: '<h2 id="linux">Linux</h2><a href="#linux">ok</a><a href="#nowhere">x</a><a href="/about/#team">y</a><a href="/about/#ok">z</a>',
      }),
      'about/index.html': page({ path: '/about/', body: '<h2 id="ok">ok</h2>' }),
      'sitemap.xml': SITEMAP(['/', '/about/']),
    }),
  );
  has(messages, 'index.html: dead anchor #nowhere');
  has(messages, 'index.html: dead anchor /about/#team');
  assert.equal(messages.length, 2, messages.join('\n'));
});

test('JSON-LD scripts are allowed, other inline scripts are not', async () => {
  const ok = await checkSite(
    site({ 'index.html': page({ head: '<script type="application/ld+json">{"a":1}</script>' }) }),
  );
  assert.deepEqual(ok, []);
});

test('reports dotfiles in public/ but accepts .assetsignore', async () => {
  const ok = await checkSite(site({ '.assetsignore': '.*\n' }));
  assert.deepEqual(ok, []);
  const messages = await checkSite(
    site({ '.assetsignore': '.*\n', '.DS_Store': 'x', 'assets/.hidden': 'x' }),
  );
  has(messages, '.DS_Store: dotfile in public/');
  has(messages, 'assets/.hidden: dotfile in public/');
  assert.equal(messages.length, 2, messages.join('\n'));
});
