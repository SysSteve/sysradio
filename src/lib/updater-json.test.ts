import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module without types
import { PLATFORMS, buildManifest } from '../../scripts/updater-json.mjs';

const names = [
  'App_1.2.3_universal.app.tar.gz',
  'App_1.2.3_x64-setup.exe',
  'App_1.2.3_amd64.AppImage',
  'App_1.2.3_amd64.deb',
  'App-1.2.3-1.x86_64.rpm',
  'App_1.2.3_aarch64.AppImage',
  'App_1.2.3_arm64.deb',
  'App-1.2.3-1.aarch64.rpm',
];
const assets = names.map((name, i) => ({ id: 100 + i, name }));
const sigs = Object.fromEntries(names.map((n) => [n, `sig:${n}`]));
const base = {
  version: '1.2.3',
  notes: 'n',
  pubDate: '2026-01-01T00:00:00.000Z',
  assetUrl: (id: number) => `https://x/${id}`,
};

describe('updater manifest', () => {
  it('maps all 16 platform keys to the right file and signature', () => {
    const m = buildManifest({ ...base, assets, sigs });
    expect(Object.keys(m.platforms)).toHaveLength(Object.keys(PLATFORMS).length);
    expect(Object.keys(m.platforms)).toHaveLength(16);
    expect(m.version).toBe('1.2.3');
    expect(m.platforms['windows-x86_64']).toEqual({
      signature: 'sig:App_1.2.3_x64-setup.exe',
      url: 'https://x/101',
    });
    expect(m.platforms['darwin-universal-app'].url).toBe('https://x/100');
    expect(m.platforms['linux-aarch64-deb'].signature).toBe('sig:App_1.2.3_arm64.deb');
    expect(m.platforms['linux-x86_64'].url).toBe('https://x/102');
  });

  it('fails when a platform file is missing', () => {
    const rest = assets.filter((a) => !a.name.endsWith('.rpm') || a.name.includes('aarch64'));
    expect(() => buildManifest({ ...base, assets: rest, sigs })).toThrow(/linux-x86_64-rpm/);
  });

  it('fails when a signature is missing or empty', () => {
    expect(() =>
      buildManifest({ ...base, assets, sigs: { ...sigs, 'App_1.2.3_amd64.deb': ' ' } }),
    ).toThrow(/linux-x86_64-deb/);
    const { 'App_1.2.3_x64-setup.exe': _drop, ...fewer } = sigs;
    expect(() => buildManifest({ ...base, assets, sigs: fewer })).toThrow(/windows-x86_64/);
  });
});
