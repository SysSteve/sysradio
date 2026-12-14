// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppState } from './app.svelte';
import { browserPlatform } from './platform';
import { sampleStations } from './samples';
import type { Song } from './songs';

const song = (stationId?: string): Song => ({
  title: `Titel ${stationId}`,
  station: 'X',
  heardAt: 1,
  stationId,
});

const noticeText = (app: AppState) => app.notice?.text;

async function start() {
  const platform = browserPlatform('');
  const app = new AppState(platform, new Audio());
  await app.init();
  const play = vi.spyOn(app.player, 'play').mockImplementation(() => {});
  return { app, platform, play };
}

describe('playing the station of a song', () => {
  beforeEach(() => localStorage.clear());

  it('never plays for entries without a usable id', async () => {
    const { app, platform, play } = await start();
    const lookup = vi.spyOn(platform, 'byIds');
    for (const id of [undefined, 'custom:abc']) {
      app.notice = null;
      await app.playSong(song(id));
      expect(noticeText(app)).toBe(app.t('songs.unavailable'));
    }
    await app.playSong(song('does-not-exist'));
    expect(noticeText(app)).toBe(app.t('songs.unavailable'));
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(play).not.toHaveBeenCalled();
  });

  it('plays the station the directory returns, not one built from the entry', async () => {
    const { app, play } = await start();
    await app.playSong({
      ...song('s2'),
      station: 'Forged name',
      favicon: 'https://evil.example/x',
    });
    expect(play).toHaveBeenCalledWith(sampleStations.find((s) => s.id === 's2'));
  });

  it('a slow lookup does not override a later click', async () => {
    const { app, platform, play } = await start();
    app.library = { ...app.library, favorites: [sampleStations[0]!] };
    let release: (stations: typeof sampleStations) => void = () => {};
    vi.spyOn(platform, 'byIds').mockReturnValue(new Promise((resolve) => (release = resolve)));
    const slow = app.playSong(song('s2'));
    expect(app.songLookup?.stationId).toBe('s2');
    await app.playSong(song('s1'));
    expect(app.songLookup).toBeNull();
    release([sampleStations[1]!]);
    await slow;
    expect(play).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledWith(sampleStations[0]);
    expect(app.songLookup).toBeNull();
  });

  it('a second press on the same busy row does nothing', async () => {
    const { app, platform } = await start();
    const lookup = vi.spyOn(platform, 'byIds').mockReturnValue(new Promise(() => {}));
    const row = song('s2');
    void app.playSong(row);
    await app.playSong(row);
    expect(lookup).toHaveBeenCalledTimes(1);
  });
});
