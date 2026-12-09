import type { AudioEffects } from './audio-graph';
import { headroom } from './eq';
import type { NativeMedia } from './native-media';

/** Without a poll for this long, nobody draws the spectrum any more (hidden, other tab). */
const IDLE_MS = 1500;
/** A spectrum older than this is not shown as live (playback stopped). */
const STALE_MS = 600;
const CHECK_MS = 500;

/**
 * Equalizer and spectrum of the native player (Android). The equalizer runs in the native audio
 * stage; the spectrum comes as events, but only while the UI asks for it: the first `spectrum()`
 * call switches the native tap on, and when the calls stop (hidden view, other tab, background) it
 * is switched off again, so no CPU is spent on bars nobody sees.
 */
export class NativeEffects implements AudioEffects {
  readonly bins = 128;
  #native: NativeMedia;
  #now: () => number;
  #latest = new Uint8Array(128);
  #latestAt = -Infinity;
  #sampleRate = 48000;
  #on = false;
  #lastPoll = 0;
  #timer: ReturnType<typeof setInterval> | undefined;
  #unlisten: Promise<() => void> | undefined;

  constructor(native: NativeMedia, now: () => number = () => performance.now()) {
    this.#native = native;
    this.#now = now;
  }

  get ready(): boolean {
    return this.#now() - this.#latestAt <= STALE_MS;
  }

  get sampleRate(): number {
    return this.#sampleRate;
  }

  /** Listens for spectrum events; nothing else to build natively. Safe to call repeatedly. */
  async ensure(): Promise<boolean> {
    this.#listen();
    return true;
  }

  setEq(enabled: boolean, gains: number[]) {
    void this.#native.setEq(enabled, gains, enabled ? headroom(gains) : 0).catch(() => {});
  }

  spectrum(out: Uint8Array<ArrayBuffer>): boolean {
    this.#lastPoll = this.#now();
    if (!this.#on) this.#start();
    if (!this.ready) return false;
    out.set(this.#latest.subarray(0, out.length));
    return true;
  }

  #listen() {
    this.#unlisten ??= this.#native
      .onSpectrum((event) => {
        const { bins } = event;
        for (let i = 0; i < this.#latest.length; i++) {
          this.#latest[i] = Math.min(255, Math.max(0, Math.round(Number(bins[i]) || 0)));
        }
        this.#sampleRate = event.sampleRate > 0 ? event.sampleRate : this.#sampleRate;
        this.#latestAt = this.#now();
      })
      .catch(() => {
        this.#unlisten = undefined;
        return () => {};
      });
  }

  #start() {
    this.#on = true;
    this.#listen();
    this.#native.setSpectrum(true).catch(() => this.#stop());
    this.#timer = setInterval(() => {
      if (this.#now() - this.#lastPoll > IDLE_MS) {
        this.#stop();
        void this.#native.setSpectrum(false).catch(() => {});
      }
    }, CHECK_MS);
  }

  #stop() {
    this.#on = false;
    clearInterval(this.#timer);
    this.#timer = undefined;
  }
}
