import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LATEST_JSON_URL } from '../worker/downloads.js';
import { DEFAULT_TIMEOUT_MS, createLatest } from '../worker/latest.js';

function setup(respond, options = {}) {
  const state = { calls: 0, urls: [], signals: [], time: 1_000_000 };
  const fetch = (url, init) => {
    state.calls += 1;
    state.urls.push(url);
    state.signals.push(init?.signal);
    return respond(url, init);
  };
  const latest = createLatest({ fetch, now: () => state.time, ...options });
  return { state, latest };
}

const ok = (body) => () => Promise.resolve(new Response(body, { status: 200 }));
const good = ok('{"version":"1.3.0"}');

test('reads the version from latest.json', async () => {
  const { state, latest } = setup(good);
  assert.equal(await latest.version(), '1.3.0');
  assert.equal(state.urls[0], LATEST_JSON_URL);
});

test('uses a custom url', async () => {
  const { state, latest } = setup(good, { url: 'https://example.test/latest.json' });
  await latest.version();
  assert.equal(state.urls[0], 'https://example.test/latest.json');
});

test('caches for 300 s', async () => {
  const { state, latest } = setup(good);
  await latest.version();
  state.time += 299_000;
  assert.equal(await latest.version(), '1.3.0');
  assert.equal(state.calls, 1);
  state.time += 2_000;
  assert.equal(await latest.version(), '1.3.0');
  assert.equal(state.calls, 2);
});

test('returns null for non-200, invalid JSON or invalid version', async () => {
  const cases = [
    () => Promise.resolve(new Response('nope', { status: 404 })),
    ok('<html>Error</html>'),
    ok('{"version":"v1.3.0"}'),
    ok('{"version":"1.3"}'),
    ok('{"version":"1.3.0-beta.1"}'),
    ok('{"version":"../x"}'),
    ok('{"version":130}'),
    ok('null'),
    () => Promise.reject(new Error('network down')),
  ];
  for (const respond of cases) {
    const { latest } = setup(respond);
    assert.equal(await latest.version(), null);
  }
});

test('times out after 3 s', async () => {
  assert.equal(DEFAULT_TIMEOUT_MS, 3000);
  // The fake ignores the signal, so the lookup itself has to give up.
  const { state, latest } = setup(() => new Promise(() => {}), { timeoutMs: 20 });
  assert.equal(await latest.version(), null);
  assert.equal(state.calls, 1);
  assert.ok(state.signals[0] instanceof AbortSignal);
});

test('passes an abort signal that is not yet aborted by default', async () => {
  const { state, latest } = setup(good);
  await latest.version();
  assert.equal(state.signals[0].aborted, false);
});

test('remembers a failure for 60 s', async () => {
  let fail = true;
  const { state, latest } = setup(() =>
    Promise.resolve(
      fail ? new Response('x', { status: 500 }) : new Response('{"version":"1.3.0"}'),
    ),
  );
  assert.equal(await latest.version(), null);
  state.time += 59_000;
  assert.equal(await latest.version(), null);
  assert.equal(state.calls, 1);
  fail = false;
  state.time += 2_000;
  assert.equal(await latest.version(), '1.3.0');
  assert.equal(state.calls, 2);
});

test('shares one request between concurrent callers', async () => {
  const { state, latest } = setup(good);
  const [a, b] = await Promise.all([latest.version(), latest.version()]);
  assert.equal(a, '1.3.0');
  assert.equal(b, '1.3.0');
  assert.equal(state.calls, 1);
});

test('keeps state per instance', async () => {
  const one = setup(good);
  const two = setup(good);
  await one.latest.version();
  await two.latest.version();
  assert.equal(one.state.calls, 1);
  assert.equal(two.state.calls, 1);
});
