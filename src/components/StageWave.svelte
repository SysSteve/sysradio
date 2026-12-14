<script lang="ts">
  import { idleLevels } from '../lib/spectrum';
  import { mirrorHeights } from '../lib/stage';

  /**
   * The mirrored wave across the stage: bass in the middle, treble at both edges, drawn on a
   * canvas. `levels` returns real spectrum data or null; then a calm synthetic motion is shown.
   * Without playback (or with the spectrum switched off) it is a flat line, with reduced motion
   * a calm line that never moves. Decorative.
   */
  let {
    levels,
    animated,
    tv,
    tint = null,
  }: {
    levels: (count: number) => number[] | null;
    animated: boolean;
    /** A weak device: every second frame only. */
    tv: boolean;
    /** The stage hue: the wave colour is read again when it changes. */
    tint?: number | null;
  } = $props();

  let canvas: HTMLCanvasElement | undefined = $state();
  const reduced =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  $effect(() => {
    if (!canvas) return;
    void tint;
    // Nothing moves without sound: draw the flat line once and stop. The effect runs again (and
    // the loop restarts) when `animated` turns true.
    const still = reduced || !animated;
    const el = canvas;
    const ctx = el.getContext('2d');
    if (!ctx) return;
    let shown: number[] = [];
    let frame = 0;
    let count = 0;
    let color = '';
    let colorAt = -Infinity;

    const draw = (time: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = el.clientWidth;
      const height = el.clientHeight;
      if (el.width !== Math.round(width * dpr) || el.height !== Math.round(height * dpr)) {
        el.width = Math.round(width * dpr);
        el.height = Math.round(height * dpr);
      }
      // The colour follows the station's logo; reading it once a second is enough.
      if (time - colorAt > 1000) {
        const styles = getComputedStyle(el);
        color =
          styles.getPropertyValue('--stage-wave').trim() ||
          styles.getPropertyValue('--stage-wave-neutral').trim();
        colorAt = time;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = color;
      // Dim, like everything on the stage: a bright wave glares in a dark room and burns in.
      ctx.globalAlpha = 0.42;

      if (reduced) {
        // A calm line: no motion at all.
        ctx.fillRect(0, height / 2 - 1, width, 2);
        return;
      }

      const step = tv ? 16 : 11;
      const bars = Math.max(24, Math.ceil(Math.round(width / step) / 2) * 2);
      if (bars !== count) {
        count = bars;
        shown = new Array(bars).fill(0);
      }
      const source = still ? [] : (levels(48) ?? idleLevels(48, time));
      const goal = mirrorHeights(source, bars);
      const slot = width / bars;
      const barWidth = Math.max(2, slot * 0.45);
      // Silence is a row of dots, not a gap.
      const minH = barWidth;
      for (let i = 0; i < bars; i++) {
        // Fast attack, slow release.
        const g = goal[i] ?? 0;
        shown[i] = g > shown[i]! ? g : shown[i]! * 0.88 + g * 0.12;
        const h = Math.max(minH, shown[i]! * height);
        ctx.beginPath();
        ctx.roundRect(
          i * slot + (slot - barWidth) / 2,
          (height - h) / 2,
          barWidth,
          h,
          barWidth / 2,
        );
        ctx.fill();
      }
    };

    let skip = false;
    const loop = (time: number) => {
      frame = requestAnimationFrame(loop);
      if (tv) {
        skip = !skip;
        if (skip) return;
      }
      draw(time);
    };

    if (still) {
      // Redraw only when the size changes.
      const observer = new ResizeObserver(() => draw(performance.now()));
      observer.observe(el);
      draw(performance.now());
      return () => observer.disconnect();
    }
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  });
</script>

<canvas bind:this={canvas} class="wave" data-testid="stage-wave" aria-hidden="true"></canvas>

<style>
  .wave {
    display: block;
    width: 100%;
    height: 100%;
  }
</style>
