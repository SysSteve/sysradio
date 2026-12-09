import { describe, expect, it } from 'vitest';
import { compareVersions, isNewerVersion } from './version';

describe('compareVersions', () => {
  it('orders by major, minor and patch numerically', () => {
    expect(compareVersions('0.3.7', '0.3.7')).toBe(0);
    expect(compareVersions('0.3.10', '0.3.9')).toBe(1);
    expect(compareVersions('0.4.0', '0.3.99')).toBe(1);
    expect(compareVersions('1.0.0', '0.99.99')).toBe(1);
    expect(compareVersions('0.2.0', '0.10.0')).toBe(-1);
  });
  it('accepts a leading v', () => {
    expect(compareVersions('v0.3.8', '0.3.7')).toBe(1);
  });
  it('ranks a pre-release below its release', () => {
    expect(compareVersions('1.0.0-beta.1', '1.0.0')).toBe(-1);
    expect(compareVersions('1.0.0', '1.0.0-rc.1')).toBe(1);
    expect(compareVersions('1.0.0-beta.2', '1.0.0-beta.10')).toBe(-1);
    expect(compareVersions('1.0.0-alpha', '1.0.0-alpha.1')).toBe(-1);
    expect(compareVersions('1.0.0-1', '1.0.0-alpha')).toBe(-1);
  });
  it('returns null for anything that is not a version', () => {
    expect(compareVersions('latest', '1.0.0')).toBeNull();
    expect(compareVersions('1.0', '1.0.0')).toBeNull();
    expect(compareVersions('', '')).toBeNull();
  });
});

describe('isNewerVersion', () => {
  it('is true only for a strictly newer version', () => {
    expect(isNewerVersion('0.3.8', '0.3.7')).toBe(true);
    expect(isNewerVersion('0.3.7', '0.3.7')).toBe(false);
    expect(isNewerVersion('0.3.6', '0.3.7')).toBe(false);
    expect(isNewerVersion('garbage', '0.3.7')).toBe(false);
    expect(isNewerVersion('0.3.8', '0.0.0-browser')).toBe(true);
  });
});
