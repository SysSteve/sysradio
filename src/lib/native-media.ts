/** Playback state the native player reports (mobile). */
export interface NativeState {
  status: 'idle' | 'connecting' | 'playing' | 'reconnecting' | 'error';
  stationId: string | null;
  title: string;
  /** Sleep timer end (epoch ms), or null. */
  sleepUntil: number | null;
}

/** The part of a station the native side needs to build the proxy URL itself. */
export interface NativeStation {
  id: string;
  name: string;
  url: string;
  hls: boolean;
  artworkUrl: string;
}

/**
 * Contract of the local `media` plugin (Android and iOS alike): a native player that plays the
 * proxy URL and keeps running in the background. `Platform.native` holds it on Android and iOS;
 * `null` elsewhere.
 */
export interface NativeMedia {
  play(station: NativeStation): Promise<void>;
  stop(): Promise<void>;
  setVolume(volume: number, muted: boolean): Promise<void>;
  setQueue(stations: NativeStation[]): Promise<void>;
  setSleepTimer(untilMs: number | null): Promise<void>;
  setEq(enabled: boolean, gains: number[], preGainDb: number): Promise<void>;
  setSpectrum(enabled: boolean): Promise<void>;
  getState(): Promise<NativeState>;
  deviceInfo(): Promise<{ tv: boolean; distribution?: 'github' | 'store' }>;
  /** Android only (a no-op on iOS): send the app to the background. */
  moveToBack(): Promise<void>;
  /** Android only (a no-op on iOS): finish the task and end the process. Stop playback first. */
  quit(): Promise<void>;
  /**
   * Android only (never fires on iOS): the hardware back button, in every activity of the
   * process. Without a listener the system goes on (MainActivity: to the background).
   */
  onBack(handler: () => void): Promise<() => void>;
  onState(handler: (state: NativeState) => void): Promise<() => void>;
  onSpectrum(handler: (event: { bins: number[]; sampleRate: number }) => void): Promise<() => void>;
}
