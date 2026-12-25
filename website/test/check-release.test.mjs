import assert from 'node:assert/strict';
import { test } from 'node:test';
import { missingAssets } from '../scripts/check-release.mjs';
import { TARGETS } from '../worker/downloads.js';

const names = (version) => Object.values(TARGETS).map((name) => name(version));
const BASE = 'https://github.com/SysSteve/sysradio/releases/download/';
const release = (tag, files, dir = tag) => ({
  tag_name: tag,
  assets: [...files, 'latest.json'].map((name) => ({
    name,
    browser_download_url: `${BASE}${dir}/${name}`,
  })),
});

test('a complete release has nothing missing', () => {
  assert.deepEqual(missingAssets(release('v1.3.0', names('1.3.0'))), {
    version: '1.3.0',
    missing: [],
  });
});

test('a release without latest.json is incomplete', () => {
  const full = release('v1.3.0', names('1.3.0'));
  const without = { ...full, assets: full.assets.filter((a) => a.name !== 'latest.json') };
  assert.deepEqual(missingAssets(without), {
    version: '1.3.0',
    missing: ['latest.json (asset of release v1.3.0)'],
  });
});

test('lists every missing download URL', () => {
  const files = names('1.4.0').filter((n) => !n.endsWith('.dmg') && !n.endsWith('.apk'));
  const { version, missing } = missingAssets(release('v1.4.0', files));
  assert.equal(version, '1.4.0');
  assert.deepEqual(missing, [
    `${BASE}v1.4.0/SysRadio_1.4.0_universal.dmg`,
    `${BASE}v1.4.0/SysRadio_1.4.0_android-universal.apk`,
  ]);
});

test('renamed files are reported as missing', () => {
  const files = names('1.3.0').map((n) => n.replace('_x64-setup.exe', '_x64_en-US.msi'));
  assert.deepEqual(missingAssets(release('v1.3.0', files)).missing, [
    `${BASE}v1.3.0/SysRadio_1.3.0_x64-setup.exe`,
  ]);
});

test('a download URL under another tag path is reported as missing', () => {
  const { missing } = missingAssets(release('v1.3.0', names('1.3.0'), '1.3.0'));
  assert.equal(missing.length, Object.keys(TARGETS).length);
  assert.equal(missing[0], `${BASE}v1.3.0/SysRadio_1.3.0_x64-setup.exe`);
});

test('files of another version do not count', () => {
  const { missing } = missingAssets(release('v1.4.0', names('1.3.0')));
  assert.equal(missing.length, Object.keys(TARGETS).length);
});

test('rejects a tag without the v prefix', () => {
  assert.equal(missingAssets(release('1.3.0', names('1.3.0'))).version, null);
});

test('rejects malformed tags and bodies', () => {
  for (const tag of ['v1.3', '1.3.0-beta.1', 'latest', '../x', '', undefined, 5]) {
    assert.deepEqual(missingAssets(release(tag, names('1.3.0'))), { version: null, missing: [] });
  }
  assert.equal(missingAssets(null).version, null);
  assert.equal(missingAssets('<html>').version, null);
});

test('a release without an assets list misses everything', () => {
  const { missing } = missingAssets({ tag_name: 'v1.3.0' });
  assert.equal(missing.length, Object.keys(TARGETS).length + 1);
});
