import type { NativeMedia, NativeState, NativeStation } from './native-media';
import type { PlayerLike, PlayerStatus } from './player.svelte';
import type { Station } from './types';

/** What `NativePlayer` needs from the app around it. */
export interface NativePlayerOptions {
  /** Stations the native side switched to by itself (next/previous) are looked up by id. */
  lookup: (id: string) => Station | undefined;
  /** Proxied logo address for the notification. */
  artwork: (station: Station) => string;
}

/** How long the start waits for the native state. */
const RESTORE_TIMEOUT_MS = 3000;

export function toNativeStation(station: Station, artworkUrl: string): NativeStation {
  return {
    id: station.id,
    name: station.name,
    url: station.url,
    hls: station.hls === true,
    artworkUrl,
  };
}

/**
 * The player of the mobile apps: playback runs in the native service (it survives the
 * background and a locked screen), this class mirrors its state and sends the commands.
 * Stopping really disconnects; playing always starts live, as with the web player.
 */
export class NativePlayer implements PlayerLike {
  station = $state<Station | null>(null);
  status = $state<PlayerStatus>('idle');
  title = $state('');
  volume = $state(0.8);
  muted = $state(false);

  readonly #native: NativeMedia;
  readonly #options: NativePlayerOptions;
  /** Station of our own `play()` whose first native state has not arrived yet. */
  #pending: string | null = null;
  #unsubscribe: Promise<() => void>;
  onStart: (station: Station) => void = () => {};
  onPlaying: () => void = () => {};

  constructor(native: NativeMedia, options: NativePlayerOptions) {
    this.#native = native;
    this.#options = options;
    this.#unsubscribe = native.onState((state) => this.#apply(state));
  }

  get active(): boolean {
    return this.status !== 'idle' && this.status !== 'error';
  }

  /** The native side counts its own sessions; titles come to it directly. */
  get session(): string {
    return 'native';
  }

  play(station: Station) {
    this.station = station;
    this.title = '';
    this.status = 'connecting';
    this.#pending = station.id;
    this.onStart(station);
    this.#native.play(toNativeStation(station, this.#options.artwork(station))).catch(() => {
      this.#pending = null;
      this.status = 'error';
    });
  }

  /** Restores the last station without playing it. */
  select(station: Station) {
    if (this.active) return;
    this.station = station;
  }

  stop() {
    this.#pending = null;
    this.status = 'idle';
    this.title = '';
    void this.#native.stop().catch(() => {});
  }

  toggle() {
    if (this.active) this.stop();
    else if (this.station) this.play(this.station);
  }

  setVolume(volume: number) {
    this.volume = Math.min(1, Math.max(0, Math.round(volume * 100) / 100));
    if (this.volume > 0 && this.muted) this.muted = false;
    this.#sendVolume();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    this.#sendVolume();
  }

  /** Titles reach the native side from Rust and come back in its state; nothing to do here. */
  nowPlaying() {}

  /** The favourites are the queue for next and previous (also from the lock screen). */
  setQueue(stations: Station[]) {
    const list = stations.map((s) => toNativeStation(s, this.#options.artwork(s)));
    void this.#native.setQueue(list).catch(() => {});
  }

  /**
   * The process may have outlived the web view: pick up what is playing. Never holds the start
   * up for long: without an answer the first event tells.
   */
  async restore() {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), RESTORE_TIMEOUT_MS);
    });
    try {
      const state = await Promise.race([this.#native.getState(), timeout]);
      if (state) this.#apply(state, false);
    } catch {
      // No native state yet; the first event will tell.
    } finally {
      clearTimeout(timer);
    }
  }

  async dispose() {
    (await this.#unsubscribe)();
  }

  #sendVolume() {
    void this.#native.setVolume(this.volume, this.muted).catch(() => {});
  }

  #apply(state: NativeState, announce = true) {
    // Events of the station before our own `play()` are stale.
    if (this.#pending) {
      if (state.stationId !== this.#pending) return;
      this.#pending = null;
    }
    const before = this.status;
    if (state.status === 'idle' || state.status === 'error') {
      this.status = state.status;
      this.title = '';
      return;
    }
    if (state.stationId && state.stationId !== this.station?.id) {
      // The native side switched by itself (next, previous): history and click counting.
      const next = this.#options.lookup(state.stationId);
      if (next) {
        this.station = next;
        if (announce) this.onStart(next);
      }
    }
    this.status = state.status;
    this.title = state.title;
    if (announce && state.status === 'playing' && before !== 'playing') this.onPlaying();
  }
}
