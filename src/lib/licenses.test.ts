// @vitest-environment node
import { expect, it } from 'vitest';
// @ts-expect-error plain JS build script without type declarations
import { androidPackages, platformPackages, render } from '../../scripts/licenses.mjs';
// @ts-expect-error plain JS build script without type declarations
import { parseDependencies } from '../../scripts/android-libraries.mjs';

it('lists every license text once, with all packages using it', () => {
  const apache = 'Apache License\nVersion 2.0';
  const out: string = render([
    {
      name: 'b',
      version: '1.0.0',
      license: 'MIT OR Apache-2.0',
      repository: '',
      texts: ['MIT (c) B', apache],
    },
    { name: 'a', version: '2.0.0', license: 'Apache-2.0', repository: '', texts: [apache] },
    { name: 'c', version: '0.1.0', license: 'BSD-3-Clause', repository: 'https://c', texts: [] },
  ]);
  expect(out.match(/Apache License/g)).toHaveLength(1);
  expect(out).toContain('a 2.0.0 (Apache-2.0), b 1.0.0 (MIT OR Apache-2.0)');
  expect(out).toContain('MIT (c) B');
  expect(out).toContain('c 0.1.0: BSD-3-Clause https://c');
  expect(out).toContain('(3 packages)');
});

it('knows a licence for every Android library in the checked-in list', () => {
  const packages = androidPackages();
  expect(packages.length).toBeGreaterThan(50);
  expect(
    packages.find((p: { name: string }) => p.name === 'androidx.media3:media3-exoplayer'),
  ).toMatchObject({ license: 'Apache-2.0' });
  for (const p of packages) expect(p.texts[0]).toContain('Apache License');
  expect(() => androidPackages(['com.unknown:lib:1.0'])).toThrow(/No licence known/);
});

it('adds the platform extras by target', () => {
  const names = (t: string): string[] => platformPackages(t).map((p: { name: string }) => p.name);
  expect(names('aarch64-linux-android').length).toBeGreaterThan(50);
  expect(names('x86_64-unknown-linux-gnu').join()).toContain('FFmpeg');
  expect(platformPackages('x86_64-unknown-linux-gnu')[0].license).toBe('GPL-2.0-or-later');
  expect(platformPackages('x86_64-unknown-linux-gnu')[0].texts[0]).toContain('GNU GENERAL PUBLIC');
  expect(names('aarch64-apple-ios')).toEqual(['SwiftRs']);
  expect(names('x86_64-pc-windows-msvc')).toEqual([]);
});

it('parses Gradle dependency output into resolved coordinates', () => {
  const out = [
    '+--- org.jetbrains.kotlin:kotlin-stdlib:1.9.24 -> 2.2.10',
    '|    \\--- org.jetbrains:annotations:13.0 -> 23.0.0',
    '+--- org.rustls:rustls-platform-verifier -> 0.2.0',
    '+--- project :tauri-android',
    '\\--- androidx.core:core:1.13.1 (*)',
  ].join('\n');
  expect(parseDependencies(out)).toEqual([
    'androidx.core:core:1.13.1',
    'org.jetbrains.kotlin:kotlin-stdlib:2.2.10',
    'org.jetbrains:annotations:23.0.0',
    'org.rustls:rustls-platform-verifier:0.2.0',
  ]);
});
