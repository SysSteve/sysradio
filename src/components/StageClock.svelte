<script lang="ts">
  import { litDots } from '../lib/stage';

  /**
   * The studio clock: 60 dots around the time (every fifth one larger). The dots up to the
   * current second are lit, the current one brightest, the rest stays dim. Decorative apart from
   * the time itself, which is plain text.
   */
  let { locale }: { locale: string } = $props();

  let now = $state(new Date());

  // Once a second, aligned to the wall clock so the dot moves when the second changes.
  $effect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      now = new Date();
      timer = setTimeout(tick, 1000 - (Date.now() % 1000) + 5);
    };
    tick();
    return () => clearTimeout(timer);
  });

  const lit = $derived(litDots(now.getSeconds()));
  const time = $derived(
    now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
  );

  const DOTS = Array.from({ length: 60 }, (_, i) => {
    const angle = (i / 60) * 2 * Math.PI;
    return {
      x: 100 + 92 * Math.sin(angle),
      y: 100 - 92 * Math.cos(angle),
      r: i % 5 === 0 ? 3.4 : 1.9,
    };
  });
</script>

<div class="clock" data-testid="stage-clock">
  <svg viewBox="0 0 200 200" aria-hidden="true">
    {#each DOTS as dot, i (i)}
      <circle cx={dot.x} cy={dot.y} r={dot.r} class:lit={i < lit - 1} class:now={i === lit - 1} />
    {/each}
  </svg>
  <time class="time" datetime={now.toTimeString().slice(0, 5)}>{time}</time>
</div>

<style>
  .clock {
    position: relative;
    width: var(--clock-size);
    aspect-ratio: 1;
    container-type: inline-size;
  }

  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }

  circle {
    fill: var(--stage-muted);
    opacity: 0.3;
  }

  circle.lit {
    opacity: 1;
  }

  circle.now {
    fill: var(--stage-text);
    opacity: 1;
  }

  .time {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    font-size: 21cqi;
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.02em;
    color: var(--stage-text);
  }
</style>
