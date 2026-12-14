/** Logic of the stage (fullscreen clock and wave); the view itself lives in the components. */

export interface WakeInput {
  /** The stage is open. */
  open: boolean;
  /** The window is fullscreen (phone: the system bars are hidden). */
  fullscreen: boolean;
  /** A station is playing right now (not connecting, not stopped, not failed). */
  playing: boolean;
  /** The page is shown (not minimized, not hidden to the tray, not behind the lock screen). */
  visible: boolean;
  form: 'desktop' | 'phone' | 'tv';
}

/**
 * Whether the app asks the system to keep the display on. Only while the stage is open in
 * fullscreen, shown, and audio plays; everything else lets the screen sleep as usual. TV never asks:
 * the native player already holds the screen while playing.
 */
export function wantsWake({ open, fullscreen, playing, visible, form }: WakeInput): boolean {
  if (form === 'tv') return false;
  return open && fullscreen && playing && visible;
}

const clamp01 = (value: number) => (Number.isNaN(value) ? 0 : Math.min(1, Math.max(0, value)));

/**
 * Mirrors spectrum levels around the middle: `levels[0]` (the bass) sits in the centre and the
 * treble at both edges. Returns `bars` heights (0–1), `bars` rounded up to an even number so
 * both halves match; unusable values count as silence.
 */
export function mirrorHeights(levels: number[], bars: number): number[] {
  const count = Math.max(0, Math.ceil(bars / 2) * 2);
  const half = count / 2;
  const side = Array.from({ length: half }, (_, k) =>
    levels.length === 0 ? 0 : clamp01(levels[Math.floor((k * levels.length) / half)] ?? 0),
  );
  return [...side].reverse().concat(side);
}

/** Seconds (0–59) as lit dots of the studio clock: the current second is lit too. */
export function litDots(seconds: number): number {
  return Math.min(60, Math.max(1, Math.floor(seconds) + 1));
}
