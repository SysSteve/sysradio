// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { AppState } from './app.svelte';
import { browserPlatform } from './platform';

/** An app on the given simulated device, started with a quiet saved volume (as set by an older version). */
async function start(form: 'tv' | 'phone' | 'desktop') {
  localStorage.setItem('sysradio:settings', JSON.stringify({ volume: 0.3, muted: true }));
  const app = new AppState(
    browserPlatform(form === 'desktop' ? '' : `?simulate=${form}`),
    new Audio(),
  );
  await app.init();
  return app;
}

describe('volume', () => {
  beforeEach(() => localStorage.clear());

  it('TV: plays at full volume and unmuted whatever was saved', async () => {
    const app = await start('tv');
    expect(app.player.volume).toBe(1);
    expect(app.player.muted).toBe(false);
  });

  it('TV: the saved settings are left alone', async () => {
    const app = await start('tv');
    expect(app.settings.volume).toBe(0.3);
    expect(app.settings.muted).toBe(true);
  });

  it('TV: volume and mute actions do nothing', async () => {
    const app = await start('tv');
    app.run('volumeDown');
    app.run('mute');
    app.setVolume(0.2);
    app.setMuted(true);
    expect(app.player.volume).toBe(1);
    expect(app.player.muted).toBe(false);
    expect(app.settings.volume).toBe(0.3);
  });

  it('phone: like TV, the hardware keys own the volume', async () => {
    const app = await start('phone');
    expect(app.player.volume).toBe(1);
    expect(app.player.muted).toBe(false);
    app.run('volumeDown');
    app.setMuted(true);
    expect(app.player.volume).toBe(1);
    expect(app.player.muted).toBe(false);
    expect(app.settings.volume).toBe(0.3);
  });

  it('desktop: keeps the saved volume and still changes it', async () => {
    const app = await start('desktop');
    expect(app.player.volume).toBe(0.3);
    expect(app.player.muted).toBe(true);
    app.run('volumeUp');
    expect(app.player.volume).toBeCloseTo(0.35);
  });
});
