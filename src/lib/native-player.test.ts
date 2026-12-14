import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NativeMedia, NativeState, NativeStation } from './native-media';
import { NativePlayer, toNativeStation } from './native-player.svelte';
import { sampleStations } from './samples';
import type { Station } from './types';

const [a, b, c] = sampleStations as [Station, Station, Station];

/** A native player that only records what it is told, and lets the test push states. */
class FakeNative implements NativeMedia {
  calls: [string, ...unknown[]][] = [];
  handlers = new Set<(state: NativeState) => void>();
  state: NativeState = { status: 'idle', stationId: null, title: '', sleepUntil: null };
  failPlay = false;
  async play(station: NativeStation) {
    this.calls.push(['play', station]);
    if (this.failPlay) throw new Error('no service');
  }
  async stop() {
    this.calls.push(['stop']);
  }
  async setVolume(volume: number, muted: boolean) {
    this.calls.push(['setVolume', volume, muted]);
  }
  async setQueue(stations: NativeStation[]) {
    this.calls.push(['setQueue', stations.map((s) => s.id)]);
  }
  async setSleepTimer(until: number | null) {
    this.calls.push(['setSleepTimer', until]);
  }
  async setEq() {}
  async setSpectrum() {}
  async setKeepAwake() {}
  async setImmersive() {}
  async getState() {
    return this.state;
  }
  async deviceInfo() {
    return { tv: false };
  }
  async moveToBack() {}
  async quit() {}
  async onBack() {
    return () => {};
  }
  async onState(handler: (state: NativeState) => void) {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }
  async onSpectrum() {
    return () => {};
  }
  emit(status: NativeState['status'], stationId: string | null, title = '') {
    const state: NativeState = { status, stationId, title, sleepUntil: null };
    for (const handler of this.handlers) handler(state);
  }
}

describe('NativePlayer', () => {
  let native: FakeNative;
  let player: NativePlayer;
  let started: string[];
  let played: number;
  beforeEach(() => {
    native = new FakeNative();
    player = new NativePlayer(native, {
      lookup: (id) => [a, b, c].find((s) => s.id === id),
      artwork: (s) => `logo:${s.id}`,
    });
    started = [];
    played = 0;
    player.onStart = (s) => started.push(s.id);
    player.onPlaying = () => played++;
  });

  it('hands the station with its logo to the native side and counts the start once', () => {
    player.play(a);
    expect(native.calls).toEqual([['play', toNativeStation(a, `logo:${a.id}`)]]);
    expect(player.status).toBe('connecting');
    expect(player.station?.id).toBe(a.id);
    expect(started).toEqual([a.id]);
    native.emit('connecting', a.id);
    native.emit('playing', a.id, 'Song');
    expect(started).toEqual([a.id]);
    expect(player.status).toBe('playing');
    expect(player.title).toBe('Song');
    expect(player.active).toBe(true);
    expect(played).toBe(1);
  });

  it('ignores states of the previous station until the new one reports', () => {
    player.play(a);
    native.emit('playing', a.id);
    player.play(b);
    native.emit('playing', a.id, 'stale');
    expect(player.station?.id).toBe(b.id);
    expect(player.title).toBe('');
    native.emit('connecting', b.id);
    native.emit('playing', b.id, 'fresh');
    expect(player.title).toBe('fresh');
    expect(started).toEqual([a.id, b.id]);
  });

  it('follows the native side when it switches by itself and counts that start', () => {
    player.play(a);
    native.emit('playing', a.id);
    native.emit('connecting', b.id);
    expect(player.station?.id).toBe(b.id);
    expect(started).toEqual([a.id, b.id]);
    expect(played).toBe(1);
    native.emit('playing', b.id);
    expect(played).toBe(2);
  });

  it('plays again after a reconnect', () => {
    player.play(a);
    native.emit('playing', a.id);
    native.emit('reconnecting', a.id);
    expect(player.status).toBe('reconnecting');
    native.emit('playing', a.id);
    expect(played).toBe(2);
  });

  it('stop disconnects, and a pause from outside goes idle', () => {
    player.play(a);
    native.emit('playing', a.id, 'Song');
    player.stop();
    expect(native.calls.at(-1)).toEqual(['stop']);
    expect(player.status).toBe('idle');
    expect(player.title).toBe('');
    player.play(a);
    native.emit('playing', a.id);
    native.emit('idle', a.id); // Bluetooth pause, audio focus lost, sleep timer
    expect(player.status).toBe('idle');
    expect(player.station?.id).toBe(a.id);
  });

  it('toggle starts the last station and stops a running one', () => {
    player.toggle();
    expect(native.calls).toEqual([]);
    player.select(c);
    player.toggle();
    expect(native.calls[0]?.[0]).toBe('play');
    native.emit('playing', c.id);
    player.toggle();
    expect(native.calls.at(-1)).toEqual(['stop']);
  });

  it('shows an error when the native side cannot start', async () => {
    native.failPlay = true;
    player.play(a);
    await vi.waitFor(() => expect(player.status).toBe('error'));
    expect(player.active).toBe(false);
  });

  it('sends volume and mute, and unmutes when the volume is raised', () => {
    player.setVolume(0.456);
    expect(player.volume).toBe(0.46);
    player.setMuted(true);
    player.setVolume(0.3);
    expect(player.muted).toBe(false);
    expect(native.calls).toEqual([
      ['setVolume', 0.46, false],
      ['setVolume', 0.46, true],
      ['setVolume', 0.3, false],
    ]);
  });

  it('passes the favourites on as the queue', () => {
    player.setQueue([a, b]);
    expect(native.calls).toEqual([['setQueue', [a.id, b.id]]]);
  });

  it('picks up a station that keeps playing, without counting a start', async () => {
    native.state = { status: 'playing', stationId: b.id, title: 'Song', sleepUntil: null };
    await player.restore();
    expect(player.station?.id).toBe(b.id);
    expect(player.status).toBe('playing');
    expect(player.title).toBe('Song');
    expect(started).toEqual([]);
    expect(played).toBe(0);
  });

  it('does not hold the start up when the native side does not answer', async () => {
    vi.useFakeTimers();
    try {
      native.getState = () => new Promise(() => {});
      const done = player.restore();
      await vi.advanceTimersByTimeAsync(3000);
      await done;
      expect(player.status).toBe('idle');
    } finally {
      vi.useRealTimers();
    }
  });

  it('restore of an idle native side leaves the selection alone', async () => {
    player.select(a);
    await player.restore();
    expect(player.station?.id).toBe(a.id);
    expect(player.status).toBe('idle');
  });

  it('unsubscribes on dispose', async () => {
    await player.dispose();
    expect(native.handlers.size).toBe(0);
  });
});
