import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  LATEST_JSON_URL,
  RELEASES_URL,
  TARGETS,
  assetUrl,
  isVersion,
} from '../worker/downloads.js';

test('asset names follow the 1.3.0 release', () => {
  const base = 'https://github.com/SysSteve/sysradio/releases/download/v1.3.0/';
  assert.equal(assetUrl('windows', '1.3.0'), base + 'SysRadio_1.3.0_x64-setup.exe');
  assert.equal(assetUrl('macos', '1.3.0'), base + 'SysRadio_1.3.0_universal.dmg');
  assert.equal(assetUrl('linux-appimage', '1.3.0'), base + 'SysRadio_1.3.0_amd64.AppImage');
  assert.equal(assetUrl('linux-appimage-arm64', '1.3.0'), base + 'SysRadio_1.3.0_aarch64.AppImage');
  assert.equal(assetUrl('linux-deb', '1.3.0'), base + 'SysRadio_1.3.0_amd64.deb');
  assert.equal(assetUrl('linux-deb-arm64', '1.3.0'), base + 'SysRadio_1.3.0_arm64.deb');
  assert.equal(assetUrl('linux-rpm', '1.3.0'), base + 'SysRadio-1.3.0-1.x86_64.rpm');
  assert.equal(assetUrl('linux-rpm-arm64', '1.3.0'), base + 'SysRadio-1.3.0-1.aarch64.rpm');
  assert.equal(assetUrl('android', '1.3.0'), base + 'SysRadio_1.3.0_android-universal.apk');
  assert.equal(assetUrl('ios', '1.3.0'), null);
});

test('rejects malformed versions', () => {
  for (const v of ['v1.3.0', '1.3', '1.3.0-beta.1', '../x', '', null, 130]) {
    assert.equal(isVersion(v), false);
  }
  assert.equal(isVersion('1.3.0'), true);
});

test('does not resolve inherited object keys as targets', () => {
  assert.equal(assetUrl('constructor', '1.3.0'), null);
  assert.equal(assetUrl('__proto__', '1.3.0'), null);
  assert.deepEqual(Object.keys(TARGETS).length, 9);
});

test('exposes the release URLs', () => {
  assert.equal(RELEASES_URL, 'https://github.com/SysSteve/sysradio/releases/latest');
  assert.equal(
    LATEST_JSON_URL,
    'https://github.com/SysSteve/sysradio/releases/latest/download/latest.json',
  );
});
