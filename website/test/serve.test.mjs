import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { after, before, test } from 'node:test';
import { startServer } from '../scripts/serve.mjs';

let server;
let base;

before(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sysradio-serve-'));
  mkdirSync(join(dir, 'about'));
  mkdirSync(join(dir, 'assets'));
  mkdirSync(join(dir, 'evil.com'));
  writeFileSync(join(dir, 'index.html'), '<p><span data-version>latest version</span></p>');
  writeFileSync(join(dir, 'about', 'index.html'), '<p>about</p>');
  writeFileSync(join(dir, '404.html'), '<p>not found</p>');
  writeFileSync(join(dir, 'assets', 'site.css'), 'body{}');
  writeFileSync(join(dir, 'site.webmanifest'), '{}');
  server = await startServer({ dir, port: 0 });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

const get = (path, init) => fetch(base + path, { redirect: 'manual', ...init });

test('serves pages with the current version and directory index', async () => {
  const home = await get('/');
  assert.equal(home.status, 200);
  assert.match(await home.text(), /<span data-version>1\.3\.0<\/span>/);
  assert.equal((await get('/about/')).status, 200);
});

test('redirects a directory without slash with 307', async () => {
  const response = await get('/about');
  assert.equal(response.status, 307);
  assert.equal(response.headers.get('location'), '/about/');
});

test('answers every unknown path with the 404 page', async () => {
  for (const path of ['/nope', '/__not-found__', '/a/b/c']) {
    const response = await get(path);
    assert.equal(response.status, 404, path);
    assert.match(await response.text(), /not found/);
  }
});

test('sets MIME types by extension', async () => {
  assert.match((await get('/assets/site.css')).headers.get('content-type'), /^text\/css/);
  assert.equal(
    (await get('/site.webmanifest')).headers.get('content-type'),
    'application/manifest+json',
  );
});

test('honours If-None-Match with 304', async () => {
  const first = await get('/assets/site.css');
  const etag = first.headers.get('etag');
  assert.ok(etag);
  const second = await get('/assets/site.css', { headers: { 'If-None-Match': etag } });
  assert.equal(second.status, 304);
});

test('redirects downloads to the test version', async () => {
  const response = await get('/download/macos');
  assert.equal(response.status, 302);
  assert.match(response.headers.get('location'), /\/v1\.3\.0\/SysRadio_1\.3\.0_universal\.dmg$/);
});

test('serves the test latest.json', async () => {
  const response = await get('/__test/latest.json');
  assert.deepEqual(await response.json(), { version: '1.3.0' });
});

test('redirects keep the encoded path and never leave the host', async () => {
  const response = await get('/%2F%2Fevil.com');
  assert.equal(response.status, 307);
  assert.equal(response.headers.get('location'), '/%2F%2Fevil.com/');
  const index = await get('/about/index.html');
  assert.equal(index.headers.get('location'), '/about/');
});

test('takes the version upstream from the server, not from the Host header', async () => {
  const body = await new Promise((done, fail) => {
    const req = request(
      {
        host: '127.0.0.1',
        port: server.address().port,
        path: '/',
        headers: { Host: 'other.invalid' },
      },
      (res) => {
        let text = '';
        res.on('data', (chunk) => (text += chunk));
        res.on('end', () => done(text));
      },
    );
    req.on('error', fail);
    req.end();
  });
  assert.match(body, /<span data-version>1\.3\.0<\/span>/);
});
