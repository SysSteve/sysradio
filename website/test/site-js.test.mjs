import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detectPlatform } from '../public/assets/site.js';

const table = [
  [
    'Windows 11 Chrome',
    {
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
      platform: 'Win32',
      maxTouchPoints: 0,
    },
    'windows',
  ],
  [
    'Windows on ARM',
    {
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; ARM64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
      platform: 'Windows',
      maxTouchPoints: 0,
    },
    'windows',
  ],
  [
    'macOS Safari',
    {
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
      platform: 'MacIntel',
      maxTouchPoints: 0,
    },
    'macos',
  ],
  [
    'iPad with desktop user agent',
    {
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
      platform: 'MacIntel',
      maxTouchPoints: 5,
    },
    'ios',
  ],
  [
    'iPhone',
    {
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      platform: 'iPhone',
      maxTouchPoints: 5,
    },
    'ios',
  ],
  [
    'Android Chrome',
    {
      userAgent:
        'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
      platform: 'Linux armv81',
      maxTouchPoints: 5,
    },
    'android',
  ],
  [
    'Fire TV Silk',
    {
      userAgent:
        'Mozilla/5.0 (Linux; Android 9; AFTMM Build/PS7233) AppleWebKit/537.36 (KHTML, like Gecko) Silk/120.4 like Chrome/120.0.0.0 Safari/537.36',
      platform: 'Linux armv8l',
      maxTouchPoints: 0,
    },
    'android',
  ],
  [
    'Fire TV Silk without platform',
    { userAgent: 'AFTMM Silk/120.4', platform: '', maxTouchPoints: 0 },
    'android',
  ],
  [
    'Ubuntu Firefox x86_64',
    {
      userAgent: 'Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0',
      platform: 'Linux x86_64',
      maxTouchPoints: 0,
    },
    'linux',
  ],
  [
    'Linux aarch64',
    {
      userAgent:
        'Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36',
      platform: 'Linux aarch64',
      maxTouchPoints: 0,
    },
    'linux',
  ],
  [
    'ChromeOS',
    {
      userAgent:
        'Mozilla/5.0 (X11; CrOS x86_64 16093.57.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
      platform: 'Linux x86_64',
      maxTouchPoints: 0,
    },
    null,
  ],
  [
    'Xbox Edge',
    {
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64; Xbox; Xbox One) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edge/44.18363.8131',
      platform: 'Win32',
      maxTouchPoints: 0,
    },
    null,
  ],
  [
    'macOS webview with Darwin in the user agent',
    {
      userAgent: 'SysRadio/1 CFNetwork/1490.0.4 Darwin/23.0.0',
      platform: 'MacIntel',
      maxTouchPoints: 0,
    },
    'macos',
  ],
  [
    'Linux user agent mentioning Microsoft',
    {
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/140.0.0.0 Safari/537.36 Microsoft',
      platform: 'Linux x86_64',
      maxTouchPoints: 0,
    },
    'linux',
  ],
  ['empty', {}, null],
];

test('detectPlatform', async (t) => {
  for (const [name, input, expected] of table) {
    await t.test(name, () => assert.equal(detectPlatform(input), expected));
  }
});

test('detectPlatform uses the client-hints platform name', () => {
  assert.equal(
    detectPlatform({ platform: 'Windows', userAgent: '', maxTouchPoints: 0 }),
    'windows',
  );
  assert.equal(detectPlatform({ platform: 'macOS', userAgent: '', maxTouchPoints: 0 }), 'macos');
  assert.equal(detectPlatform({ platform: 'Chrome OS', userAgent: '', maxTouchPoints: 0 }), null);
});
