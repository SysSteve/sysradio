import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RELEASES_URL } from '../worker/downloads.js';
import { createHandler } from '../worker/index.js';

const PLACEHOLDER = '<span data-version>latest version</span>';
const MAC_URL =
  'https://github.com/SysSteve/sysradio/releases/download/v1.3.0/SysRadio_1.3.0_universal.dmg';
const NOT_FOUND_PAGE = '<!doctype html><title>Not found</title>';

const SECURITY_HEADERS = {
  'content-security-policy':
    "default-src 'none'; img-src 'self'; style-src 'self'; script-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};

/** Fake asset store: known paths return their page, everything else the 404 page. */
function fakeAssets(pages = {}) {
  const calls = [];
  const defaults = {
    '/': [`<p>${PLACEHOLDER} and ${PLACEHOLDER}</p>`, 'text/html; charset=utf-8'],
    '/robots.txt': [`User-agent: *\n${PLACEHOLDER}`, 'text/plain'],
  };
  const all = { ...defaults, ...pages };
  return {
    calls,
    fetch(request) {
      const { pathname } = new URL(request.url);
      calls.push(pathname);
      const page = all[pathname];
      if (page) {
        return Promise.resolve(
          new Response(page[0], {
            status: 200,
            headers: { 'content-type': page[1], 'content-length': String(page[0].length) },
          }),
        );
      }
      return Promise.resolve(
        new Response(NOT_FOUND_PAGE, {
          status: 404,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
      );
    },
  };
}

function setup({ version = '1.3.0', pages } = {}) {
  const latest = { version: () => Promise.resolve(version) };
  const assets = fakeAssets(pages);
  const handler = createHandler({ latest });
  const run = (url, init, ctx) => handler(new Request(url, init), { ASSETS: assets }, ctx);
  return { run, assets };
}

const BASE = 'https://sysradio.org';

test('redirects www to the bare domain with 301', async () => {
  const { run } = setup();
  const res = await run('https://www.sysradio.org/privacy/?a=1#x', { redirect: 'manual' });
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('location'), 'https://sysradio.org/privacy/?a=1');
});

test('redirects http to https with 301', async () => {
  const { run } = setup();
  const res = await run('http://sysradio.org/imprint/?b=2', { redirect: 'manual' });
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('location'), 'https://sysradio.org/imprint/?b=2');
  const both = await run('http://www.sysradio.org/', { redirect: 'manual' });
  assert.equal(both.headers.get('location'), 'https://sysradio.org/');
});

test('does not touch other hosts such as a local server', async () => {
  const { run } = setup();
  const res = await run('http://localhost:4174/');
  assert.equal(res.status, 200);
});

test('download redirects with 302 to the asset', async () => {
  const { run } = setup();
  const res = await run(`${BASE}/download/macos`, { redirect: 'manual' });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), MAC_URL);
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('normalizes download paths', async () => {
  const { run } = setup();
  for (const path of [
    '/download/MacOS',
    '/download/macos/',
    '/download/macos?x=1',
    '/Download/MACOS/',
  ]) {
    const res = await run(`${BASE}${path}`, { redirect: 'manual' });
    assert.equal(res.status, 302, path);
    assert.equal(res.headers.get('location'), MAC_URL, path);
  }
});

test('unknown download target is 404 from ASSETS 404 page', async () => {
  const { run } = setup();
  for (const path of [
    '/download',
    '/download/',
    '/download/ios',
    '/download/macos/extra',
    '/download//evil.com',
  ]) {
    const res = await run(`${BASE}${path}`, { redirect: 'manual' });
    assert.equal(res.status, 404, path);
    assert.equal(res.headers.get('location'), null, path);
    assert.equal(await res.text(), NOT_FOUND_PAGE, path);
  }
});

test('the 404 page is served with status 404 even if ASSETS answers 200', async () => {
  const assets = {
    fetch: () =>
      Promise.resolve(new Response('page', { headers: { 'content-type': 'text/html' } })),
  };
  const handler = createHandler({ latest: { version: () => Promise.resolve('1.3.0') } });
  const res = await handler(new Request(`${BASE}/download/ios`), { ASSETS: assets });
  assert.equal(res.status, 404);
});

test('falls back to the releases page', async () => {
  const { run } = setup({ version: null });
  const res = await run(`${BASE}/download/windows`, { redirect: 'manual' });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), RELEASES_URL);
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('falls back to the releases page when the lookup throws', async () => {
  const handler = createHandler({ latest: { version: () => Promise.reject(new Error('boom')) } });
  const res = await handler(new Request(`${BASE}/download/windows`), { ASSETS: fakeAssets() });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), RELEASES_URL);
});

test('never answers 500 when ASSETS fails', async () => {
  const handler = createHandler({ latest: { version: () => Promise.resolve('1.3.0') } });
  const assets = { fetch: () => Promise.reject(new Error('down')) };
  const res = await handler(new Request(`${BASE}/`), { ASSETS: assets });
  assert.notEqual(res.status, 500);
  assert.equal(res.status, 503);
  assert.equal(
    res.headers.get('content-security-policy'),
    SECURITY_HEADERS['content-security-policy'],
  );
});

test('injects the version into html', async () => {
  const { run } = setup();
  const res = await run(`${BASE}/`);
  assert.equal(res.status, 200);
  assert.equal(
    await res.text(),
    '<p><span data-version>1.3.0</span> and <span data-version>1.3.0</span></p>',
  );
  assert.equal(res.headers.get('cache-control'), 'public, max-age=300');
  assert.equal(res.headers.get('content-length'), null);
  assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
});

test('keeps the placeholder when the version is unknown', async () => {
  const { run } = setup({ version: null });
  const res = await run(`${BASE}/`);
  assert.equal(await res.text(), `<p>${PLACEHOLDER} and ${PLACEHOLDER}</p>`);
  assert.equal(res.headers.get('cache-control'), 'public, max-age=300');
});

test('leaves non-html responses unchanged', async () => {
  const { run } = setup();
  const res = await run(`${BASE}/robots.txt`);
  assert.equal(await res.text(), `User-agent: *\n${PLACEHOLDER}`);
  assert.equal(res.headers.get('cache-control'), null);
  assert.ok(res.headers.get('content-length'));
});

test('does not look up the version for non-html responses', async () => {
  let lookups = 0;
  const latest = {
    version: () => {
      lookups += 1;
      return Promise.resolve('1.3.0');
    },
  };
  const handler = createHandler({ latest });
  await handler(new Request(`${BASE}/robots.txt`), { ASSETS: fakeAssets() });
  assert.equal(lookups, 0);
});

test('keeps the shared version lookup alive through ctx.waitUntil', async () => {
  const { run } = setup();
  const kept = [];
  const ctx = { waitUntil: (p) => kept.push(p) };
  await run(`${BASE}/`, undefined, ctx);
  await run(`${BASE}/download/macos`, undefined, ctx);
  assert.equal(kept.length, 2);
  assert.ok(kept.every((p) => typeof p.then === 'function'));
});

test('rejects other methods', async () => {
  const { run } = setup();
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
    const res = await run(`${BASE}/`, { method });
    assert.equal(res.status, 405, method);
    assert.equal(res.headers.get('allow'), 'GET, HEAD', method);
  }
});

test('HEAD answers like GET without a body', async () => {
  const { run } = setup();
  const get = await run(`${BASE}/`);
  const head = await run(`${BASE}/`, { method: 'HEAD' });
  assert.equal(head.status, get.status);
  assert.equal(head.headers.get('content-type'), get.headers.get('content-type'));
  assert.equal(head.headers.get('cache-control'), get.headers.get('cache-control'));
  assert.equal(await head.text(), '');
  const dl = await run(`${BASE}/download/macos`, { method: 'HEAD', redirect: 'manual' });
  assert.equal(dl.status, 302);
  assert.equal(dl.headers.get('location'), MAC_URL);
  const nf = await run(`${BASE}/download/ios`, { method: 'HEAD' });
  assert.equal(nf.status, 404);
  assert.equal(await nf.text(), '');
});

test('sets security headers on every response', async () => {
  const { run } = setup();
  const responses = [
    await run(`${BASE}/`),
    await run(`${BASE}/robots.txt`),
    await run(`${BASE}/missing`),
    await run(`${BASE}/download/macos`, { redirect: 'manual' }),
    await run(`${BASE}/download/ios`),
    await run('https://www.sysradio.org/', { redirect: 'manual' }),
    await run('http://sysradio.org/', { redirect: 'manual' }),
    await run(`${BASE}/`, { method: 'POST' }),
    await run(`${BASE}/`, { method: 'HEAD' }),
  ];
  for (const res of responses) {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      assert.equal(res.headers.get(name), value, `${res.status} ${name}`);
    }
  }
});

/** Fake asset store with validators: a request with If-None-Match gets a 304. */
function conditionalAssets() {
  const calls = [];
  return {
    calls,
    fetch(request) {
      const { pathname } = new URL(request.url);
      const conditional = request.headers.has('if-none-match');
      calls.push({ pathname, conditional });
      const html = pathname === '/';
      const type = html ? 'text/html; charset=utf-8' : 'image/svg+xml';
      const headers = {
        'content-type': type,
        etag: '"abc"',
        'last-modified': 'Wed, 01 Jan 2026 00:00:00 GMT',
      };
      if (conditional) return Promise.resolve(new Response(null, { status: 304, headers }));
      return Promise.resolve(
        new Response(html ? `<p>${PLACEHOLDER}</p>` : '<svg/>', { status: 200, headers }),
      );
    },
  };
}

test('serves HTML without validators', async () => {
  const handler = createHandler({ latest: { version: () => Promise.resolve('1.3.0') } });
  const res = await handler(new Request(`${BASE}/`), { ASSETS: conditionalAssets() });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('etag'), null);
  assert.equal(res.headers.get('last-modified'), null);
  assert.equal(await res.text(), '<p><span data-version>1.3.0</span></p>');
});

test('a conditional request for HTML gets the full page, not a 503', async () => {
  const handler = createHandler({ latest: { version: () => Promise.resolve('1.3.1') } });
  const assets = conditionalAssets();
  const res = await handler(new Request(`${BASE}/`, { headers: { 'If-None-Match': '"abc"' } }), {
    ASSETS: assets,
  });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), '<p><span data-version>1.3.1</span></p>');
  assert.equal(res.headers.get('etag'), null);
  assert.deepEqual(
    assets.calls.map((c) => c.conditional),
    [true, false],
  );
});

test('a conditional request for a non-HTML asset passes the 304 through', async () => {
  const handler = createHandler({ latest: { version: () => Promise.resolve('1.3.0') } });
  const assets = conditionalAssets();
  const res = await handler(
    new Request(`${BASE}/icon.svg`, { headers: { 'If-None-Match': '"abc"' } }),
    {
      ASSETS: assets,
    },
  );
  assert.equal(res.status, 304);
  assert.equal(res.headers.get('etag'), '"abc"');
  assert.equal(assets.calls.length, 1);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    assert.equal(res.headers.get(name), value, name);
  }
});

test('a failing lookalike path is 503, a failing download path goes to the releases page', async () => {
  const handler = createHandler({ latest: { version: () => Promise.resolve('1.3.0') } });
  const assets = { fetch: () => Promise.reject(new Error('down')) };
  const lookalike = await handler(new Request(`${BASE}/downloads-foo`), { ASSETS: assets });
  assert.equal(lookalike.status, 503);
  const download = await handler(new Request(`${BASE}/download/ios`), { ASSETS: assets });
  assert.equal(download.status, 302);
  assert.equal(download.headers.get('location'), RELEASES_URL);
});
