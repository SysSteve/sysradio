/**
 * Timing of the stage: on a TV, after a while without input while a station plays, the stage
 * takes over by itself (the system screensaver cannot: the display is held awake while playing,
 * and a static, bright UI would burn in and light the room); everywhere, the stage pill opens it
 * at once. Its content hops to a new random spot once a minute so no pixel stays lit.
 *
 * This module holds only the logic: when it shows, where the content sits, and whether a key
 * is swallowed. Timers and the random source are injected, so tests run without waiting.
 */

/** No input for this long while playing: the stage shows (TV). */
export const AMBIENT_IDLE_MS = 5 * 60_000;
/** The content block moves to a new position this often. */
export const AMBIENT_HOP_MS = 60_000;
/** Opacity fade out before a hop and fade in after it (each half of the ~1 s crossfade). */
export const AMBIENT_FADE_MS = 500;
/** Back and clicks arriving this soon after the view was dismissed belong to the same press. */
export const AMBIENT_GUARD_MS = 400;

/** Position of the content block inside the safe area, each axis 0 (start) to 1 (end). */
export interface AmbientPosition {
  x: number;
  y: number;
}

export interface AmbientView {
  visible: boolean;
  position: AmbientPosition;
  /** The block is fading out or in around a hop (CSS lowers its opacity). */
  fading: boolean;
}

export interface AmbientOptions {
  /** TV form only: shows the view by itself after the idle time. `open()` works everywhere. */
  enabled: boolean;
  /** Called whenever the view changes. */
  onChange: (view: AmbientView) => void;
  idleMs?: number;
  hopMs?: number;
  /** 0 for reduced motion: the block jumps without a fade. */
  fadeMs?: number;
  random?: () => number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
}

/** Keys of the media session and the TV's volume; they pass through even to a visible view. */
export function isMediaKey(key: string): boolean {
  return key.startsWith('Media') || key.startsWith('AudioVolume');
}

/** A random point of the safe area, kept off the exact edges so text never sits on them. */
export function randomPosition(random: () => number): AmbientPosition {
  const pick = () => 0.05 + 0.9 * Math.min(1, Math.max(0, random()));
  return { x: pick(), y: pick() };
}

export class AmbientController {
  #o: Required<Omit<AmbientOptions, 'onChange' | 'enabled'>> & AmbientOptions;
  #playing = false;
  #idleTimer: unknown;
  #hopTimer: unknown;
  #fadeTimer: unknown;
  #dismissedAt = -Infinity;
  #view: AmbientView = { visible: false, position: { x: 0.5, y: 0.5 }, fading: false };

  constructor(options: AmbientOptions) {
    this.#o = {
      idleMs: AMBIENT_IDLE_MS,
      hopMs: AMBIENT_HOP_MS,
      fadeMs: AMBIENT_FADE_MS,
      random: Math.random,
      now: Date.now,
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
      ...options,
    };
  }

  get view(): AmbientView {
    return this.#view;
  }

  /**
   * The station plays (also buffering, reconnecting); false when stopped or failed. A visible
   * view stays (the stage then shows the clock and "stopped"); only the idle timer ends.
   */
  setPlaying(playing: boolean) {
    if (playing === this.#playing) return;
    this.#playing = playing;
    if (playing && this.#o.enabled && !this.#view.visible) this.#armIdle();
    else if (!playing) this.#cancelIdle();
  }

  /** Shows the view right now (the stage pill), playing or not. */
  open() {
    if (this.#view.visible) return;
    this.#cancelIdle();
    this.#emit({ visible: true, position: randomPosition(this.#o.random), fading: false });
    this.#armHop();
  }

  /** Hides the view without the dismissal guard (closed from outside: fullscreen left, mini). */
  close() {
    if (!this.#view.visible) return;
    this.#hide();
    if (this.#playing) this.#armIdle();
  }

  /**
   * Any input. Returns true when it dismissed the view: the caller then swallows the key, so the
   * press that wakes the screen does not also act (Back leaving the app, OK stopping playback).
   */
  activity(): boolean {
    if (this.#view.visible) {
      this.#dismissedAt = this.#o.now();
      this.#hide();
      if (this.#playing) this.#armIdle();
      return true;
    }
    if (this.#playing && this.#o.enabled) this.#armIdle();
    return false;
  }

  /** True shortly after a dismissal: a second event of the same press (Back, click). */
  recentlyDismissed(): boolean {
    return this.#o.now() - this.#dismissedAt < AMBIENT_GUARD_MS;
  }

  dispose() {
    this.#cancelTimers();
  }

  #cancelIdle() {
    if (this.#idleTimer !== undefined) this.#o.clearTimer(this.#idleTimer);
    this.#idleTimer = undefined;
  }

  #armIdle() {
    if (!this.#o.enabled) return;
    this.#cancelIdle();
    this.#idleTimer = this.#o.setTimer(() => this.#show(), this.#o.idleMs);
  }

  #show() {
    this.#idleTimer = undefined;
    if (!this.#playing || !this.#o.enabled) return;
    this.#emit({ visible: true, position: randomPosition(this.#o.random), fading: false });
    this.#armHop();
  }

  #armHop() {
    this.#hopTimer = this.#o.setTimer(() => this.#hop(), this.#o.hopMs);
  }

  #hop() {
    this.#hopTimer = undefined;
    if (!this.#view.visible) return;
    // The next hop counts from the start of this one, so the block moves once a minute.
    this.#armHop();
    const move = () => {
      this.#fadeTimer = undefined;
      this.#emit({ visible: true, position: randomPosition(this.#o.random), fading: false });
    };
    if (this.#o.fadeMs <= 0) return move();
    this.#emit({ ...this.#view, fading: true });
    this.#fadeTimer = this.#o.setTimer(move, this.#o.fadeMs);
  }

  #cancelTimers() {
    for (const id of [this.#idleTimer, this.#hopTimer, this.#fadeTimer])
      if (id !== undefined) this.#o.clearTimer(id);
    this.#idleTimer = this.#hopTimer = this.#fadeTimer = undefined;
  }

  #hide() {
    this.#cancelTimers();
    this.#emit({ ...this.#view, visible: false, fading: false });
  }

  #emit(view: AmbientView) {
    const changed =
      view.visible !== this.#view.visible ||
      view.fading !== this.#view.fading ||
      view.position !== this.#view.position;
    this.#view = view;
    if (changed) this.#o.onChange(view);
  }
}
