<script lang="ts">
  import {
    SCENES,
    UNIT,
    defaultBg,
    drawLandscape,
    envelope,
    readPalette,
    type Bg,
  } from '../lib/winter-scenes';
  import { SceneChooser, firstDelay, nextDelay, type SceneId } from '../lib/winter-schedule';

  /**
   * Small winter landscape in a strip along the bottom edge (the host keeps that strip free of
   * controls) with a short scene now and then (decorative). It fills the nearest positioned
   * ancestor; the host decides the layer. Only the sleigh of one scene flies higher up.
   * `random` is the only source of chance, so tests can inject it. Scenes only run while the
   * area is at least `minSceneHeight` tall (and with reduced motion never). A `winter-scene` event ({ id, at }) on the canvas starts a scene
   * right away, `at` seconds in (used by the browser tests and screenshots).
   */
  let {
    random = Math.random,
    minSceneHeight = 100,
  }: { random?: () => number; minSceneHeight?: number } = $props();

  const IDLE_MS = 1000 / 8;
  const ACTIVE_MS = 1000 / 30;
  const reduced =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  let canvas: HTMLCanvasElement | undefined = $state();

  $effect(() => {
    if (!canvas) return;
    const el = canvas;
    const ctx = el.getContext('2d');
    if (!ctx) return;
    const chooser = new SceneChooser();
    let palette = readPalette(el);
    let active: { id: SceneId; start: number } | null = null;
    let nextAt: number | null = null;
    let last = 0;
    let frame = 0;
    let hiddenAt: number | null = null;

    const draw = (time: number) => {
      const dpr = window.devicePixelRatio || 1;
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
        el.width = Math.round(w * dpr);
        el.height = Math.round(h * dpr);
      }
      // The landscape lives in the strip at the bottom edge (WINTER_STRIP px, drawn at 2x).
      const s = UNIT;
      const W = w / s;
      const H = h / s;
      ctx.setTransform(dpr * s, 0, 0, dpr * s, 0, h * dpr);
      ctx.clearRect(0, -H, W, H);
      const bg: Bg = defaultBg();
      bg.glow = reduced ? 1 : 0.5 + 0.5 * Math.sin(time / 1100);
      const env = { c: ctx, W, H, p: palette };
      let t = 0;
      let scene = active ? SCENES[active.id] : null;
      if (active && scene) {
        t = (time - active.start) / 1000;
        if (t >= scene.duration(W)) {
          active = null;
          scene = null;
          nextAt = time + nextDelay(random);
        } else Object.assign(bg, scene.bg?.(t, W));
      }
      drawLandscape(env, bg);
      if (active && scene) {
        ctx.save();
        ctx.globalAlpha = envelope(t, scene.duration(W));
        scene.draw(env, t);
        ctx.restore();
      }
      el.dataset.scene = active ? active.id : '';
    };

    // Colours follow the colour scheme.
    const scheme = matchMedia('(prefers-color-scheme: dark)');
    const onScheme = () => {
      palette = readPalette(el);
      draw(performance.now());
    };
    scheme.addEventListener('change', onScheme);

    if (reduced) {
      // Still landscape only: drawn once, and again when the size changes.
      const redraw = () => draw(0);
      redraw();
      const observer = new ResizeObserver(redraw);
      observer.observe(el);
      return () => {
        observer.disconnect();
        scheme.removeEventListener('change', onScheme);
      };
    }

    const onForce = (e: Event) => {
      const detail = (e as CustomEvent<{ id: SceneId; at?: number }>).detail;
      if (!detail || !(detail.id in SCENES) || el.clientHeight < minSceneHeight) return;
      const now = performance.now();
      active = { id: detail.id, start: now - (detail.at ?? 0) * 1000 };
      draw(now);
      last = now;
    };
    el.addEventListener('winter-scene', onForce);

    // A hidden window stands still: its time does not count towards the scene or the schedule.
    const onVisibility = () => {
      if (document.hidden) hiddenAt = performance.now();
      else if (hiddenAt !== null) {
        const gap = performance.now() - hiddenAt;
        hiddenAt = null;
        if (active) active.start += gap;
        if (nextAt !== null) nextAt += gap;
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    const loop = (time: number) => {
      frame = requestAnimationFrame(loop);
      if (document.hidden) return;
      if (nextAt === null) nextAt = time + firstDelay(random);
      if (!active && time >= nextAt) {
        if (el.clientHeight >= minSceneHeight) active = { id: chooser.pick(random), start: time };
        else nextAt = time + nextDelay(random);
      }
      if (time - last < (active ? ACTIVE_MS : IDLE_MS) - 2) return;
      last = time;
      draw(time);
    };
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('winter-scene', onForce);
      document.removeEventListener('visibilitychange', onVisibility);
      scheme.removeEventListener('change', onScheme);
    };
  });
</script>

<canvas bind:this={canvas} class="winter" data-testid="winter-scene" aria-hidden="true"></canvas>

<style>
  .winter {
    display: block;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
</style>
