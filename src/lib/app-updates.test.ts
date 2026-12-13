// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppState } from './app.svelte';
import { browserPlatform } from './platform';

describe('update checks', () => {
  beforeEach(() => localStorage.clear());

  it('a store build never checks, not even when asked', async () => {
    localStorage.setItem('sysradio:fake-update', '9.9.9');
    const platform = browserPlatform('?simulate=store');
    const check = vi.spyOn(platform, 'checkUpdate');
    const app = new AppState(platform, new Audio());
    await app.init();
    await app.checkForUpdate(true);
    expect(app.updateStatus).toBe('idle');
    expect(app.update).toBeNull();
    expect(check).not.toHaveBeenCalled();
  });

  it('other builds still check when asked', async () => {
    localStorage.setItem('sysradio:fake-update', '9.9.9');
    const app = new AppState(browserPlatform('?simulate=notify'), new Audio());
    await app.init();
    await app.checkForUpdate(true);
    expect(app.updateStatus).toBe('available');
  });
});
