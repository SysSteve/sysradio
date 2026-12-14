<script lang="ts">
  /**
   * Quiet falling snow behind the content (decorative). Sits in the nearest positioned
   * ancestor; the host decides the layer (z-index) and the size.
   */
  const FRAME_MS = 1000 / 30;
  const reduced =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  interface Flake {
    x: number;
    y: number;
    r: number;
    speed: number;
    phase: number;
    sway: number;
    alpha: number;
  }

  let canvas: HTMLCanvasElement | undefined = $state();

  /** Deterministic pseudo-random numbers, so reduced-motion stills look the same each time. */
  function rng(seed: number) {
    let s = seed;
    return () => {
      s = (s * 1664525 + 1013904223) % 4294967296;
      return s / 4294967296;
    };
  }

  $effect(() => {
    if (!canvas) return;
    const el = canvas;
    const ctx = el.getContext('2d');
    if (!ctx) return;
    const random = rng(7);
    const flakes: Flake[] = Array.from({ length: 60 }, () => ({
      x: random(),
      y: random(),
      r: 0.8 + random() * 1.5,
      speed: 0.022 + random() * 0.03,
      phase: random() * Math.PI * 2,
      sway: 0.006 + random() * 0.012,
      alpha: 0.25 + random() * 0.3,
    }));
    const color = getComputedStyle(el).getPropertyValue('--on-sleeve').trim() || '#ffffff';
    let frame = 0;
    let last = 0;

    const draw = (time: number, step: number) => {
      const dpr = window.devicePixelRatio || 1;
      const width = el.clientWidth;
      const height = el.clientHeight;
      if (el.width !== Math.round(width * dpr) || el.height !== Math.round(height * dpr)) {
        el.width = Math.round(width * dpr);
        el.height = Math.round(height * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      // About 32 flakes at 400 px, scaled with the width.
      const count = Math.min(flakes.length, Math.max(12, Math.round((width / 400) * 32)));
      ctx.fillStyle = color;
      for (let i = 0; i < count; i++) {
        const f = flakes[i]!;
        f.y = (f.y + f.speed * step) % 1;
        const x = (f.x + Math.sin(time / 1800 + f.phase) * f.sway) * width;
        ctx.globalAlpha = f.alpha;
        ctx.beginPath();
        ctx.arc(x, f.y * height, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    if (reduced) {
      // Standing flakes only: drawn once, and again when the size changes.
      const redraw = () => draw(0, 0);
      redraw();
      const observer = new ResizeObserver(redraw);
      observer.observe(el);
      return () => observer.disconnect();
    }

    const loop = (time: number) => {
      frame = requestAnimationFrame(loop);
      if (document.hidden) {
        last = 0;
        return;
      }
      if (time - last < FRAME_MS - 2) return;
      // Seconds since the previous drawn frame, capped so a pause never makes flakes jump.
      const step = last ? Math.min((time - last) / 1000, 0.1) : 0;
      last = time;
      draw(time, step);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  });
</script>

<canvas bind:this={canvas} class="snow" data-testid="festive" aria-hidden="true"></canvas>

<style>
  .snow {
    display: block;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
</style>
