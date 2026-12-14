<script lang="ts">
  import type { AmbientView } from '../lib/ambient';
  import type { AppState } from '../lib/app.svelte';
  import { stationMeta } from '../lib/library';
  import { toLevels } from '../lib/spectrum';
  import Cover from './Cover.svelte';
  import StageClock from './StageClock.svelte';
  import StageWave from './StageWave.svelte';

  /**
   * The stage: a full-screen, dark, dim view with cover, title, station, the studio clock and a
   * mirrored wave. Opened by the stage pill (everywhere) and, on a TV, after a rest period. The
   * App's input handling closes it (any key, click, Back) and moves the blocks (`view.position`)
   * once a minute, so nothing bright stays in one place.
   */
  let { app, view, onclose }: { app: AppState; view: AmbientView; onclose: () => void } = $props();

  const t = $derived(app.t);
  const player = $derived(app.player);
  const caps = $derived(app.platform.capabilities);
  const station = $derived(player.station);
  const playing = $derived(player.status === 'playing');
  const showTitle = $derived(playing && player.title !== '');
  /** The big line: the song, or the station while there is no song. */
  const headline = $derived(showTitle ? player.title : (station?.name ?? t('player.nothing')));
  /** What stands under it next to the station: Live, or why there is no sound. */
  const reason = $derived(
    playing
      ? ''
      : player.status === 'connecting'
        ? t('player.connecting')
        : player.status === 'reconnecting'
          ? t('player.reconnecting')
          : player.status === 'error'
            ? t('player.error')
            : t('stage.stopped'),
  );

  /** The same rule as the player's: song titles are read out only when the user wants it. */
  const announcement = $derived(
    showTitle && app.settings.announceTitles ? t('player.nowPlaying', player.title) : '',
  );

  const buffer = new Uint8Array(128);
  /** Real spectrum where the platform has one; the wave falls back to a calm motion otherwise. */
  function levels(count: number): number[] | null {
    if (!caps.spectrum || !app.graph.spectrum(buffer)) return null;
    return toLevels(buffer, count, app.graph.sampleRate);
  }

  let dialog: HTMLDialogElement | undefined = $state();
  // A modal dialog sits above anything else in the top layer (an open dialog of the app) and
  // makes the rest of the page inert for assistive technology.
  $effect(() => {
    if (dialog && !dialog.open) dialog.showModal();
  });

  /** The clock hops on its own diagonal, so it never lines up with the block. */
  const clockX = $derived(1 - view.position.y);
  const clockY = $derived(view.position.x);
</script>

<dialog
  bind:this={dialog}
  class="stage"
  aria-label={t('stage.label')}
  data-testid="stage"
  oncancel={(e) => e.preventDefault()}
>
  <!-- The way out for assistive technology; anyone else closes with any key or a tap. -->
  <button class="visually-hidden" type="button" aria-label={t('stage.close')} onclick={onclose}
  ></button>

  <div class="field">
    <div class="slot">
      <div
        class="block"
        class:fading={view.fading}
        style:--x={view.position.x}
        style:--y={view.position.y}
      >
        <div class="cover">
          <Cover
            favicon={station?.favicon}
            logoUrl={app.platform.logoUrl}
            palette={app.sleeve.palette}
            size="var(--stage-cover)"
            dim="stage"
          />
        </div>
        <div class="text">
          <p class="headline">{headline}</p>
          <p class="meta">
            {#if showTitle && station}<span class="station">{station.name}</span>{/if}
            {#if playing}
              <span class="live"><span class="dot"></span>{t('player.live')}</span>
            {:else}
              <span class="state">{reason}</span>
            {/if}
            {#if !showTitle && station && playing}
              <span class="station">{stationMeta(station)}</span>
            {/if}
          </p>
        </div>
      </div>
    </div>

    <div class="slot clock-slot">
      <div class="clock-pos" class:fading={view.fading} style:--x={clockX} style:--y={clockY}>
        <StageClock locale={app.locale} />
      </div>
    </div>
  </div>

  <div class="wave">
    <StageWave
      {levels}
      animated={playing && app.settings.visualizer}
      tv={caps.form === 'tv'}
      tint={app.sleeve.palette?.hue ?? null}
    />
  </div>
  <p class="visually-hidden" role="status">{announcement}</p>
</dialog>

<style>
  .stage {
    --pad-x: calc(var(--size-tv-overscan-x) + var(--space-5));
    position: fixed;
    inset: 0;
    width: 100%;
    max-width: none;
    height: 100%;
    max-height: none;
    margin: 0;
    padding: 0;
    border: 0;
    background: var(--stage-bg);
    color: var(--stage-text);
    overflow: hidden;
    container: stage / size;
  }

  .stage::backdrop {
    background: var(--stage-bg);
  }

  /* The upper two thirds: the block on the left, the clock on the right (below it when narrow). */
  .field {
    --stage-cover: min(26cqh, 18cqw);
    --clock-size: min(34cqh, 24cqw);
    position: absolute;
    inset: calc(var(--inset-top) + var(--size-tv-overscan-y) + var(--space-5))
      calc(var(--inset-right) + var(--pad-x)) 36% calc(var(--inset-left) + var(--pad-x));
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: var(--space-5);
  }

  .slot {
    position: relative;
    min-width: 0;
    min-height: 0;
  }

  .clock-slot {
    width: var(--clock-size);
  }

  /*
   * A block sits at a fraction of its slot on each axis; moving it back by the same fraction of
   * its own size keeps it inside the slot at every position.
   */
  .block,
  .clock-pos {
    position: absolute;
    left: calc(var(--x) * 100%);
    top: calc(var(--y) * 100%);
    transform: translate(calc(var(--x) * -100%), calc(var(--y) * -100%));
    transition: opacity 0.5s ease;
    animation: stage-in 1s ease both;
  }

  .block {
    display: flex;
    align-items: center;
    gap: var(--space-5);
    width: max-content;
    max-width: 100%;
  }

  .clock-pos {
    width: var(--clock-size);
  }

  .block.fading,
  .clock-pos.fading {
    opacity: 0;
  }

  /* The cover is dimmed so no bright plate burns in. */
  .cover {
    flex: none;
    opacity: 0.62;
  }

  .text {
    min-width: 0;
    display: grid;
    gap: var(--space-2);
  }

  .headline,
  .meta {
    margin: 0;
    overflow-wrap: anywhere;
  }

  .headline {
    font-size: clamp(var(--font-size-xl), 4.6cqw, calc(var(--font-size-2xl) * 2.4));
    line-height: 1.15;
    font-weight: 400;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-3);
    font-size: clamp(var(--font-size-md), 1.9cqw, var(--font-size-2xl));
    color: var(--stage-muted);
  }

  .live {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
  }

  .dot {
    width: 0.55em;
    height: 0.55em;
    border-radius: var(--radius-pill);
    background: currentColor;
  }

  .wave {
    position: absolute;
    left: calc(var(--inset-left) + var(--size-tv-overscan-x));
    right: calc(var(--inset-right) + var(--size-tv-overscan-x));
    bottom: calc(var(--inset-bottom) + var(--size-tv-overscan-y) + var(--space-4));
    height: 28%;
  }

  /* Narrow and tall (a phone): block above, clock below, both centred. */
  @container stage (max-width: 559px) {
    .field {
      --stage-cover: min(36cqw, 16cqh);
      --clock-size: min(46cqw, 20cqh);
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr) var(--clock-size);
      gap: var(--space-4);
    }

    .clock-slot {
      width: auto;
    }

    .block {
      flex-direction: column;
      gap: var(--space-4);
      text-align: center;
    }

    .headline {
      -webkit-line-clamp: 2;
      line-clamp: 2;
      font-size: clamp(var(--font-size-xl), 7cqw, var(--font-size-2xl));
    }

    .meta {
      justify-content: center;
      font-size: var(--font-size-md);
    }
  }

  @keyframes stage-in {
    from {
      opacity: 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .block,
    .clock-pos {
      transition: none;
      animation: none;
    }
  }
</style>
