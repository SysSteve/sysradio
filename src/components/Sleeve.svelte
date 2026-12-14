<script lang="ts">
  import Pin from '@lucide/svelte/icons/pin';
  import PictureInPicture from '@lucide/svelte/icons/picture-in-picture-2';
  import Volume from '@lucide/svelte/icons/volume-2';
  import VolumeOff from '@lucide/svelte/icons/volume-x';
  import type { AppState } from '../lib/app.svelte';
  import { ariaKeys } from '../lib/keybindings';
  import { stationMeta } from '../lib/library';
  import { tooltip } from '../lib/tooltip';
  import type { ShortcutAction } from '../lib/types';
  import { WINTER_STRIP } from '../lib/winter-scenes';
  import Cover from './Cover.svelte';
  import Festive from './Festive.svelte';
  import FestiveTree from './FestiveTree.svelte';
  import SleevePills from './SleevePills.svelte';
  import WinterScene from './WinterScene.svelte';

  /**
   * The sleeve: the player surface in the colour of the station's logo. Cover, title, station,
   * pills and the volume row. On a wide window it is a card beside the list, on a narrow one a
   * compact band on top (the shell's container query decides, see App.svelte).
   */
  let {
    app,
    labelled = false,
    onstage = () => {},
  }: { app: AppState; labelled?: boolean; onstage?: () => void } = $props();

  const t = $derived(app.t);
  const player = $derived(app.player);
  const caps = $derived(app.platform.capabilities);
  const station = $derived(player.station);

  /** A playing station with a title: the title is the headline, the station sits under it. */
  const showTitle = $derived(player.status === 'playing' && player.title !== '');

  const line = $derived.by(() => {
    switch (player.status) {
      case 'connecting':
        return t('player.connecting');
      case 'reconnecting':
        return t('player.reconnecting');
      case 'error':
        return t('player.error');
      default:
        return station ? stationMeta(station) : t('player.pick');
    }
  });

  /** Spoken by screen readers: problems always, song titles only when wanted. */
  const announcement = $derived.by(() => {
    if (player.status === 'error' || player.status === 'reconnecting') return line;
    if (player.status === 'playing' && player.title && app.settings.announceTitles)
      return t('player.nowPlaying', player.title);
    return '';
  });

  const tv = $derived(caps.form === 'tv');
  /** TV: "since 14:05" (local time of the start of this playback). */
  const since = $derived(
    app.playingSince
      ? new Date(app.playingSince).toLocaleTimeString(app.locale, {
          hour: '2-digit',
          minute: '2-digit',
        })
      : '',
  );
  /** TV meta line while playing: since when, then country, format and tags. */
  const tvLine = $derived(
    station && player.status === 'playing'
      ? [since && t('player.since', since), stationMeta(station)].filter(Boolean).join(' · ')
      : line,
  );

  const volumePercent = $derived(Math.round(player.volume * 100));
  const hasTools = $derived(caps.appVolume || caps.alwaysOnTop || caps.miniWindow);

  function tip(action: ShortcutAction, text: string) {
    return {
      text,
      keys: caps.keyboardShortcuts ? app.keysLabel(app.settings.shortcuts[action].local) : '',
    };
  }
  function keys(action: ShortcutAction) {
    return caps.keyboardShortcuts ? ariaKeys(app.settings.shortcuts[action].local) : undefined;
  }
  const volumeKeys = $derived(
    caps.keyboardShortcuts
      ? [app.settings.shortcuts.volumeUp.local, app.settings.shortcuts.volumeDown.local]
          .map((b) => app.keysLabel(b))
          .filter(Boolean)
          .join(' / ')
      : '',
  );
</script>

<section class="sleeve player" class:festive={app.festive} aria-label={t('player.label')}>
  {#if app.festive}
    <!-- Holiday mode: the winter scene (in its own strip) and the snow sit behind the content. -->
    <div class="festive-layer"><WinterScene /></div>
    <div class="festive-layer"><Festive /></div>
  {/if}

  <div class="cover-slot">
    <Cover
      favicon={station?.favicon}
      logoUrl={app.platform.logoUrl}
      palette={app.sleeve.palette}
      size="100%"
    />
  </div>

  <div class="info" class:song={showTitle}>
    {#if showTitle}<p class="song-title">{player.title}</p>{/if}
    <div class="station">
      <h1 class="name">{station?.name ?? t('player.nothing')}</h1>
      {#if player.status === 'playing'}
        <span class="live"><span class="dot"></span>{t('player.live')}</span>
      {/if}
    </div>
    {#if !showTitle || tv}
      <p class="line" class:error={player.status === 'error'}>
        <span class="line-text">{tv ? tvLine : line}</span>
      </p>
    {/if}
  </div>

  <div class="pill-slot">
    <SleevePills {app} {labelled} {onstage} />
  </div>

  {#if app.festive}<div class="tree-slot"><FestiveTree /></div>{/if}

  {#if hasTools}
    <div class="tools">
      {#if caps.appVolume}
        <div class="volume-group">
          <button
            class="tool"
            aria-label={player.muted ? t('player.unmute') : t('player.mute')}
            aria-keyshortcuts={keys('mute')}
            use:tooltip={tip('mute', player.muted ? t('player.unmute') : t('player.mute'))}
            onclick={() => app.setMuted(!player.muted)}
          >
            {#if player.muted || player.volume === 0}
              <VolumeOff size={20} aria-hidden="true" />
            {:else}
              <Volume size={20} aria-hidden="true" />
            {/if}
          </button>
          <input
            class="volume"
            type="range"
            min="0"
            max="100"
            step={1}
            value={volumePercent}
            aria-label={t('player.volume')}
            aria-valuetext="{volumePercent} %"
            aria-keyshortcuts={[keys('volumeUp'), keys('volumeDown')].filter(Boolean).join(' ') ||
              undefined}
            use:tooltip={{ text: `${t('player.volume')} ${volumePercent} %`, keys: volumeKeys }}
            oninput={(e) => app.setVolume(Number(e.currentTarget.value) / 100)}
            style:--fill="{player.muted ? 0 : volumePercent}%"
          />
        </div>
      {/if}
      {#if caps.miniWindow || caps.alwaysOnTop}
        <div class="window-group">
          {#if caps.miniWindow}
            <button
              class="tool"
              aria-label={t('player.miniOn')}
              aria-keyshortcuts={keys('mini')}
              use:tooltip={tip('mini', t('player.miniOn'))}
              onclick={() => app.setMini(true)}
            >
              <PictureInPicture size={18} aria-hidden="true" />
            </button>
          {/if}
          {#if caps.alwaysOnTop}
            <button
              class="tool"
              aria-label={t('player.pinOn')}
              aria-pressed={app.settings.alwaysOnTop}
              use:tooltip={{ text: t('player.pinOn') }}
              onclick={() => app.setAlwaysOnTop(!app.settings.alwaysOnTop)}
            >
              <Pin size={18} aria-hidden="true" />
            </button>
          {/if}
        </div>
      {/if}
    </div>
  {/if}

  {#if player.status === 'error'}
    <button class="retry" onclick={() => station && player.play(station)}
      >{t('player.retry')}</button
    >
  {/if}

  <!-- Holiday mode: the landscape has its own strip below the controls. -->
  {#if app.festive}<div class="winter-strip" style:height="{WINTER_STRIP}px"></div>{/if}

  <p class="visually-hidden" role="status">{announcement}</p>
</section>

<style>
  /*
   * Narrow window (default): a compact band on top. Cover left, title and station right, the pills
   * below, then the volume row. It reaches under the status bar on phones (edge-to-edge).
   */
  .sleeve {
    position: relative;
    isolation: isolate;
    display: grid;
    /* Fixed columns: the full-width parts (pills, volume row) must not widen the cover column. */
    --sleeve-cover: 112px;
    grid-template-columns: var(--sleeve-cover) minmax(0, 1fr);
    align-items: center;
    gap: var(--space-3);
    padding: calc(var(--space-4) + var(--inset-top)) 14px var(--space-4);
    overflow: hidden;
    border-radius: 0 0 var(--radius-xl) var(--radius-xl);
    /* Solid colour: axe and forced-colours modes read it. */
    background-color: var(--sleeve);
    color: var(--on-sleeve);
    container: sleeve / inline-size;
  }

  @media (prefers-reduced-motion: no-preference) {
    .sleeve {
      transition: background-color 400ms;
    }
  }

  /* Holiday mode: the strip below the controls takes the bottom padding's place. */
  .sleeve.festive {
    padding-bottom: 0;
  }

  .festive-layer {
    position: absolute;
    inset: 0;
    z-index: -1;
    pointer-events: none;
  }

  .cover-slot {
    grid-row: 1;
    grid-column: 1;
    width: var(--sleeve-cover);
    height: var(--sleeve-cover);
  }

  @container frame (max-width: 328px) {
    .sleeve {
      --sleeve-cover: 88px;
    }
  }

  .info {
    grid-row: 1;
    grid-column: 2;
    display: grid;
    gap: 6px;
    min-width: 0;
  }

  .song-title,
  .name {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    overflow-wrap: anywhere;
    line-height: 1.2;
    letter-spacing: -0.01em;
  }

  .song-title {
    font-size: var(--font-size-xl);
    font-weight: 700;
  }

  .station {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 2px var(--space-2);
    min-width: 0;
  }

  .name {
    min-width: 0;
    font-size: var(--font-size-xl);
    font-weight: 750;
  }

  /* With a title the station is the small line under it. */
  .info.song .name {
    display: block;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: var(--font-size-sm);
    font-weight: 600;
    letter-spacing: 0;
    color: var(--on-sleeve-muted);
  }

  .line {
    min-width: 0;
    font-size: var(--font-size-sm);
    color: var(--on-sleeve-muted);
  }

  .line-text {
    display: block;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .line.error {
    color: var(--on-sleeve);
    font-weight: 700;
  }

  .live {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    flex: none;
    font-size: 0.75rem;
    font-weight: 700;
    color: var(--on-sleeve-muted);
  }

  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--on-sleeve);
    animation: pulse 1.6s ease-in-out infinite;
  }

  @keyframes pulse {
    50% {
      opacity: 0.35;
    }
  }

  .pill-slot,
  .tools,
  .retry,
  .winter-strip {
    grid-column: 1 / -1;
  }

  .pill-slot {
    min-width: 0;
  }

  /* The tree takes its own column next to the title; too narrow a window hides it. */
  .tree-slot {
    display: none;
  }

  @container frame (min-width: 368px) {
    .sleeve.festive {
      grid-template-columns: var(--sleeve-cover) minmax(0, 1fr) 36px;
    }
    .tree-slot {
      display: block;
      grid-row: 1;
      grid-column: 3;
      align-self: end;
    }
  }

  .tools {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
  }

  .tool {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 36px;
    height: 36px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-md);
    background: none;
    color: var(--on-sleeve);
  }

  :global(:root:is([data-form='phone'], [data-form='tv'])) .tool {
    width: var(--size-touch);
    height: var(--size-touch);
  }

  /* Touch screens keep :hover after a tap; only real pointers get the hover look. */
  @media (hover: none) {
    .tool:active:not(:disabled) {
      background: var(--sleeve-wash);
    }
  }

  @media (hover: hover) {
    .tool:hover:not(:disabled) {
      background: var(--sleeve-wash);
    }
  }

  .tool[aria-pressed='true'] {
    background: var(--sleeve-wash-strong);
  }

  .tool:focus-visible,
  .volume:focus-visible,
  .retry:focus-visible {
    outline-color: var(--on-sleeve);
  }

  .volume-group {
    display: flex;
    align-items: center;
    flex: 1;
    min-width: 0;
  }

  .window-group {
    display: flex;
    flex: none;
    margin-inline-start: auto;
  }

  .volume {
    flex: 1;
    min-width: 40px;
    height: 24px;
    margin: 0 var(--space-2) 0 var(--space-1);
    background: transparent;
    appearance: none;
    cursor: pointer;
  }

  .volume::-webkit-slider-runnable-track {
    height: 4px;
    border-radius: var(--radius-pill);
    background: linear-gradient(
      to right,
      var(--on-sleeve) var(--fill),
      var(--sleeve-line) var(--fill)
    );
  }

  .volume::-webkit-slider-thumb {
    appearance: none;
    width: 16px;
    height: 16px;
    margin-top: -6px;
    border-radius: 50%;
    background: var(--on-sleeve);
  }

  .volume::-moz-range-track {
    height: 4px;
    border-radius: var(--radius-pill);
    background: linear-gradient(
      to right,
      var(--on-sleeve) var(--fill),
      var(--sleeve-line) var(--fill)
    );
  }

  .volume::-moz-range-thumb {
    width: 16px;
    height: 16px;
    border: 0;
    border-radius: 50%;
    background: var(--on-sleeve);
  }

  .retry {
    justify-self: start;
    min-height: 36px;
    padding: 0 var(--space-4);
    border: 1.5px solid var(--on-sleeve);
    border-radius: var(--radius-pill);
    background: none;
    color: var(--on-sleeve);
    font-weight: 700;
  }

  :global(:root:is([data-form='phone'], [data-form='tv'])) .retry {
    min-height: var(--size-touch);
  }

  /* Narrow desktop window: the window buttons move out. */
  @media (max-width: 359px) {
    :global(:root:not([data-form='phone'])) .window-group {
      display: none;
    }
  }

  /*
   * Wide window (frame of 760 px and more): the sleeve is a card beside the list. A column: cover
   * across the card, title, pills, and the volume row at the bottom.
   */
  @container frame (min-width: 760px) {
    :global(:root:not([data-form='tv'])) .sleeve,
    :global(:root:not([data-form='tv'])) .sleeve.festive {
      display: flex;
      flex-direction: column;
      align-items: stretch;
      gap: var(--space-4);
      padding: var(--space-5) var(--space-4) var(--space-4);
      border-radius: var(--radius-xl);
    }

    :global(:root:not([data-form='tv'])) .sleeve.festive {
      padding-bottom: 0;
    }

    /*
     * The card has a height budget: the cover is the part that gives. It wants up to 300 px, shrinks
     * (square, by its aspect ratio) when title, pills, volume row and winter strip need the room,
     * and the card scrolls only when even the smallest cover does not leave enough.
     */
    :global(:root:not([data-form='tv'])) .sleeve,
    :global(:root:not([data-form='tv'])) .sleeve.festive {
      overflow-x: hidden;
      overflow-y: auto;
    }

    :global(:root:not([data-form='tv'])) .cover-slot {
      flex: 0 1 min(300px, 100cqw);
      width: auto;
      height: auto;
      min-height: 40px;
      max-width: 100%;
      aspect-ratio: 1;
      align-self: flex-start;
    }

    :global(:root:not([data-form='tv'])) .song-title,
    :global(:root:not([data-form='tv'])) .info:not(.song) .name {
      font-size: var(--font-size-2xl);
    }

    :global(:root:not([data-form='tv'])) .song-title {
      font-weight: 650;
    }

    :global(:root:not([data-form='tv'])) .info {
      gap: var(--space-2);
    }

    :global(:root:not([data-form='tv'])) .retry {
      align-self: flex-start;
    }

    :global(:root:not([data-form='tv'])) .tools {
      margin-top: auto;
    }

    :global(:root:not([data-form='tv'])) .winter-strip {
      flex: none;
    }

    :global(:root:not([data-form='tv'])) .window-group {
      display: flex;
    }

    /* The tree stands in the free space above the volume row. */
    :global(:root:not([data-form='tv'])) .tree-slot {
      display: flex;
      flex: 1 1 auto;
      min-height: 0;
      overflow: hidden;
      justify-content: flex-end;
      align-items: flex-end;
    }
  }

  /*
   * TV: a band across the top (cover left, text and pills right), read from afar. It does not
   * depend on the container query of the wide card: the TV frame is wide, but the layout differs.
   */
  :global(:root[data-form='tv']) .sleeve {
    --sleeve-cover: 8rem;
    grid-template-columns: var(--sleeve-cover) minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr) auto;
    column-gap: var(--space-3);
    row-gap: var(--space-2);
    align-items: stretch;
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-xl);
  }

  :global(:root[data-form='tv']) .cover-slot {
    grid-row: 1 / span 2;
  }

  :global(:root[data-form='tv']) .info {
    align-content: end;
    gap: var(--space-1);
  }

  :global(:root[data-form='tv']) .pill-slot,
  :global(:root[data-form='tv']) .retry {
    grid-row: 2;
    grid-column: 2;
  }

  :global(:root[data-form='tv']) .song-title,
  :global(:root[data-form='tv']) .info:not(.song) .name {
    font-size: var(--font-size-2xl);
    font-weight: 700;
  }

  :global(:root[data-form='tv']) .song-title,
  :global(:root[data-form='tv']) .name,
  :global(:root[data-form='tv']) .line-text {
    display: -webkit-box;
    white-space: normal;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }

  /* Station and live badge under the title, then the meta line. */
  :global(:root[data-form='tv']) .info.song .name {
    display: block;
    white-space: nowrap;
    font-size: var(--font-size-lg);
  }

  :global(:root[data-form='tv']) .line {
    font-size: var(--font-size-md);
  }

  :global(:root[data-form='tv']) .line-text {
    -webkit-line-clamp: 1;
    line-clamp: 1;
  }

  :global(:root[data-form='tv']) .live {
    font-size: var(--font-size-sm);
  }

  :global(:root[data-form='tv']) .dot {
    animation: none;
  }
</style>
