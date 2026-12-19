<script lang="ts">
  import { idleLevels } from '../lib/spectrum';
  import { mirrorHeights } from '../lib/stage';
  import { prefersReducedMotion } from 'svelte/motion';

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
    mode = 'wave',
    onEnergy,
    tint = null,
  }: {
    levels: (count: number) => number[] | null;
    animated: boolean;
    /** A weak device: every second frame only. */
    tv: boolean;
    mode?: 'wave' | 'ribbon' | 'pulse';
    onEnergy?: (bass: number) => void;
    /** The stage hue: the wave colour is read again when it changes. */
    tint?: number | null;
  } = $props();

  let canvas: HTMLCanvasElement | undefined = $state();

  $effect(() => {
    if (!canvas) return;
    void tint;
    // Nothing moves without sound: draw the flat line once and stop. The effect runs again (and
    // the loop restarts) when `animated` turns true.
    const reduced = prefersReducedMotion.current;
    const still = reduced || !animated;
    const style = mode;
    const energy = onEnergy;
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
      ctx.fillStyle = ctx.strokeStyle = color;
      // Dim, like everything on the stage: a bright wave glares in a dark room and burns in.
      ctx.globalAlpha = 0.42;

      if (still) energy?.(0);
      if (reduced && style === 'wave') {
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
      }
      if (!still) energy?.(shown[bars / 2]!);
      if (style === 'ribbon') {
        // Two pairs of smooth contours follow the same envelope as the bars.
        ctx.lineWidth = Math.max(2, slot * 0.16);
        for (const scale of [1, 0.58]) {
          ctx.globalAlpha = scale === 1 ? 0.74 : 0.32;
          for (const sign of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(0, height / 2);
            for (let i = 0; i < bars; i++) {
              const y = height / 2 + sign * (minH + shown[i]! * height * 0.44 * scale);
              const next = height / 2 + sign * (minH + (shown[i + 1] ?? 0) * height * 0.44 * scale);
              ctx.quadraticCurveTo((i + 0.5) * slot, y, (i + 1) * slot, (y + next) / 2);
            }
            ctx.stroke();
          }
        }
        return;
      }
      for (let i = 0; i < bars; i++) {
        const h = Math.max(minH, shown[i]! * height);
        if (style === 'pulse') {
          const x = (i + 0.5) * slot;
          const radius = slot * (0.14 + shown[i]! * 0.28);
          ctx.globalAlpha = 0.45 + 0.44 * shown[i]!;
          ctx.beginPath();
          ctx.arc(x, height / 2, radius, 0, Math.PI * 2);
          ctx.fill();
          for (const sign of [-1, 1]) {
            ctx.beginPath();
            ctx.arc(x, height / 2 + sign * (slot * 0.7 + h * 0.38), radius * 0.7, 0, Math.PI * 2);
            ctx.fill();
          }
          continue;
        }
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
