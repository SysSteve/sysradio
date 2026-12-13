<script lang="ts">
  import Heart from '@lucide/svelte/icons/heart';
  import LoaderCircle from '@lucide/svelte/icons/loader-circle';
  import PictureInPicture from '@lucide/svelte/icons/picture-in-picture-2';
  import Pin from '@lucide/svelte/icons/pin';
  import Play from '@lucide/svelte/icons/play';
  import SkipBack from '@lucide/svelte/icons/skip-back';
  import SkipForward from '@lucide/svelte/icons/skip-forward';
  import Square from '@lucide/svelte/icons/square';
  import Star from '@lucide/svelte/icons/star';
  import Volume from '@lucide/svelte/icons/volume-2';
  import VolumeOff from '@lucide/svelte/icons/volume-x';
  import type { AppState } from '../lib/app.svelte';
  import { ariaKeys } from '../lib/keybindings';
  import { stationMeta } from '../lib/library';
  import { toLevels } from '../lib/spectrum';
  import { tooltip } from '../lib/tooltip';
  import type { ShortcutAction } from '../lib/types';
  import Festive from './Festive.svelte';
  import FestiveTree from './FestiveTree.svelte';
  import SleepTimer from './SleepTimer.svelte';
  import StationLogo from './StationLogo.svelte';
  import Visualizer from './Visualizer.svelte';
  import WinterScene from './WinterScene.svelte';
  import { WINTER_STRIP } from '../lib/winter-scenes';

  let { app, paused = false }: { app: AppState; paused?: boolean } = $props();

  const t = $derived(app.t);
  const player = $derived(app.player);
  const caps = $derived(app.platform.capabilities);
  const station = $derived(player.station);
  const favorite = $derived(station ? app.isFavorite(station.id) : false);
  const busy = $derived(player.status === 'connecting' || player.status === 'reconnecting');
  const hasFavorites = $derived(app.library.favorites.length > 0);

  const line = $derived.by(() => {
    switch (player.status) {
      case 'connecting':
        return t('player.connecting');
      case 'reconnecting':
        return t('player.reconnecting');
      case 'error':
        return t('player.error');
      case 'playing':
        return player.title;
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

  const volumePercent = $derived(Math.round(player.volume * 100));

  /**
   * Tooltip with the shortcut currently assigned (it may have been changed). Devices without a
   * keyboard (phone, TV) name no shortcuts.
   */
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

  const buffer = new Uint8Array(128);
  function levels(count: number) {
    return app.graph.spectrum(buffer) ? toLevels(buffer, count, app.graph.sampleRate) : null;
  }
</script>

<section class="player" class:festive={app.festive} aria-label={t('player.label')}>
  {#if app.festive}
    <!-- Holiday mode: the winter scene (in its own strip) takes the place of the spectrum; snow falls in front. -->
    <div class="festive-layer"><WinterScene /></div>
    <div class="festive-layer"><Festive /></div>
  {:else if app.settings.visualizer && caps.spectrum}
    <div class="viz-layer">
      <Visualizer {levels} active={player.status === 'playing'} {paused} />
    </div>
  {/if}

  <div class="top">
    <StationLogo favicon={station?.favicon} logoUrl={app.platform.logoUrl} size={64} tone="hero" />
    <div class="info">
      <h1 class="name">{station?.name ?? t('player.nothing')}</h1>
      <p class="line" class:error={player.status === 'error'}>
        {#if player.status === 'playing'}<span class="live"
            ><span class="dot"></span>{t('player.live')}</span
          >{/if}
        <span class="line-text">{line}</span>
      </p>
    </div>
    {#if app.festive}<div class="tree-slot"><FestiveTree /></div>{/if}
    <div class="save">
      <button
        class="hero-btn"
        aria-label={t('player.favoriteAdd')}
        aria-pressed={favorite}
        disabled={!station}
        use:tooltip={{ text: t('player.favoriteAdd') }}
        onclick={() => station && app.toggleFavorite(station)}
      >
        <Star size={22} fill={favorite ? 'currentColor' : 'none'} aria-hidden="true" />
      </button>
      {#if app.currentSong}
        {@const song = app.currentSong}
        {@const liked = app.isLiked(song)}
        <button
          class="hero-btn"
          aria-label={t('songs.like', song.title)}
          aria-pressed={liked}
          use:tooltip={{
            text: liked ? t('songs.unlike', song.title) : t('songs.like', song.title),
          }}
          onclick={() => app.toggleLike(song)}
        >
          <Heart size={21} fill={liked ? 'currentColor' : 'none'} aria-hidden="true" />
        </button>
      {/if}
    </div>
  </div>

  <div class="controls">
    <div class="transport">
      <button
        class="hero-btn"
        aria-label={t('player.previous')}
        aria-keyshortcuts={keys('previous')}
        disabled={!hasFavorites}
        use:tooltip={tip('previous', t('player.previous'))}
        onclick={() => app.run('previous')}
      >
        <SkipBack size={20} aria-hidden="true" />
      </button>
      <button
        class="play"
        data-start-focus
        aria-label={player.active ? t('player.stop') : t('player.play')}
        aria-keyshortcuts={keys('toggle')}
        disabled={!station}
        use:tooltip={tip('toggle', player.active ? t('player.stop') : t('player.play'))}
        onclick={() => player.toggle()}
      >
        {#if busy}
          <LoaderCircle size={26} class="spin" aria-hidden="true" />
        {:else if player.active}
          <Square size={20} fill="currentColor" aria-hidden="true" />
        {:else}
          <Play size={26} fill="currentColor" aria-hidden="true" />
        {/if}
      </button>
      <button
        class="hero-btn"
        aria-label={t('player.next')}
        aria-keyshortcuts={keys('next')}
        disabled={!hasFavorites}
        use:tooltip={tip('next', t('player.next'))}
        onclick={() => app.run('next')}
      >
        <SkipForward size={20} aria-hidden="true" />
      </button>
    </div>

    {#if caps.appVolume}
      <div class="volume-group">
        <button
          class="hero-btn"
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

    <div class="window-group">
      <SleepTimer {app} />
      {#if caps.alwaysOnTop}
        <button
          class="hero-btn"
          aria-label={t('player.pinOn')}
          aria-pressed={app.settings.alwaysOnTop}
          use:tooltip={{ text: t('player.pinOn') }}
          onclick={() => app.setAlwaysOnTop(!app.settings.alwaysOnTop)}
        >
          <Pin size={18} aria-hidden="true" />
        </button>
      {/if}
      {#if caps.miniWindow}
        <button
          class="hero-btn"
          aria-label={t('player.miniOn')}
          aria-keyshortcuts={keys('mini')}
          use:tooltip={tip('mini', t('player.miniOn'))}
          onclick={() => app.setMini(true)}
        >
          <PictureInPicture size={18} aria-hidden="true" />
        </button>
      {/if}
    </div>
  </div>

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
  .player {
    position: relative;
    isolation: isolate;
    display: grid;
    gap: var(--space-3);
    /* Under the status bar on phones (edge-to-edge): the top inset joins the padding. */
    padding: calc(var(--space-4) + var(--inset-top)) var(--space-4) var(--space-3);
    overflow: hidden;
    /* Solid colour first: axe and forced-colours modes read it; the gradient sits on top. */
    background-color: var(--hero-2);
    background-image: linear-gradient(135deg, var(--hero-1) 0%, var(--hero-2) 100%);
    color: var(--on-hero);
    container-type: inline-size;
  }

  /* Holiday mode: the strip below the controls takes the bottom padding's place. */
  .player.festive {
    padding-bottom: 0;
  }

  .festive-layer {
    position: absolute;
    inset: 0;
    z-index: -1;
    pointer-events: none;
  }

  /* The tree takes its own column next to the star; too narrow a window hides it. */
  .tree-slot {
    display: none;
  }

  @container (min-width: 340px) {
    .top:has(.tree-slot) {
      grid-template-columns: auto minmax(0, 1fr) auto auto;
    }
    .tree-slot {
      display: block;
    }
  }

  .viz-layer {
    position: absolute;
    inset: auto 0 0 0;
    height: 56px;
    z-index: -1;
    opacity: 0.45;
    pointer-events: none;
    mask-image: linear-gradient(to top, #000 30%, transparent);
  }

  .top {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-3);
  }

  .save {
    display: grid;
    gap: var(--space-1);
  }

  .info {
    min-width: 0;
  }

  .name {
    font-size: var(--font-size-xl);
    font-weight: 750;
    letter-spacing: -0.01em;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .line {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    min-height: 1.4em;
    font-size: var(--font-size-sm);
    color: var(--on-hero-muted);
  }

  .line-text {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .line.error {
    color: var(--on-hero);
    font-weight: 700;
  }

  .live {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    flex: none;
    padding: 1px 7px;
    border-radius: var(--radius-pill);
    background: rgb(255 255 255 / 0.16);
    color: var(--on-hero);
    font-size: 0.6875rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--viz-1);
    animation: pulse 1.6s ease-in-out infinite;
  }

  @keyframes pulse {
    50% {
      opacity: 0.35;
    }
  }

  .controls {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
  }

  .hero-btn {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 36px;
    height: 36px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-md);
    background: none;
    color: var(--on-hero);
    opacity: 0.88;
  }

  :global(:root:is([data-form='phone'], [data-form='tv'])) .hero-btn {
    width: var(--size-touch);
    height: var(--size-touch);
  }

  /* Touch screens keep :hover after a tap; only real pointers get the hover look. */
  @media (hover: none) {
    .hero-btn:active:not(:disabled) {
      background: rgb(255 255 255 / 0.14);
      opacity: 1;
    }
  }

  @media (hover: hover) {
    .hero-btn:hover:not(:disabled) {
      background: rgb(255 255 255 / 0.14);
      opacity: 1;
    }
  }

  .hero-btn[aria-pressed='true'] {
    background: rgb(255 255 255 / 0.18);
    opacity: 1;
  }

  .hero-btn:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .hero-btn:focus-visible,
  .play:focus-visible,
  .volume:focus-visible,
  .retry:focus-visible {
    outline-color: var(--on-hero);
  }

  .play {
    display: grid;
    place-items: center;
    flex: none;
    width: 52px;
    height: 52px;
    border: 0;
    border-radius: 50%;
    background: var(--on-hero);
    color: var(--hero-2);
    transition: transform 0.12s ease;
  }

  @media (hover: hover) {
    .play:hover:not(:disabled) {
      transform: scale(1.05);
    }
  }

  .play:active:not(:disabled) {
    transform: scale(0.97);
  }

  .play:disabled {
    background: rgb(255 255 255 / 0.3);
    color: var(--hero-1);
    cursor: default;
  }

  .play :global(.spin) {
    animation: spin 1s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .volume-group {
    display: flex;
    align-items: center;
    flex: 1;
    min-width: 0;
    margin-inline-start: var(--space-2);
  }

  .window-group {
    display: flex;
    flex: none;
  }

  .volume {
    flex: 1;
    min-width: 40px;
    height: 24px;
    margin: 0 var(--space-1);
    background: transparent;
    appearance: none;
    cursor: pointer;
  }

  .volume::-webkit-slider-runnable-track {
    height: 4px;
    border-radius: var(--radius-pill);
    background: linear-gradient(
      to right,
      var(--on-hero) var(--fill),
      var(--hero-control) var(--fill)
    );
  }

  .volume::-webkit-slider-thumb {
    appearance: none;
    width: 16px;
    height: 16px;
    margin-top: -6px;
    border-radius: 50%;
    background: var(--on-hero);
  }

  .volume::-moz-range-track {
    height: 4px;
    border-radius: var(--radius-pill);
    background: linear-gradient(
      to right,
      var(--on-hero) var(--fill),
      var(--hero-control) var(--fill)
    );
  }

  .volume::-moz-range-thumb {
    width: 16px;
    height: 16px;
    border: 0;
    border-radius: 50%;
    background: var(--on-hero);
  }

  .retry {
    justify-self: start;
    min-height: 32px;
    padding: 0 var(--space-3);
    border: 1px solid var(--on-hero);
    border-radius: var(--radius-pill);
    background: none;
    color: var(--on-hero);
    font-weight: 700;
  }

  /*
   * TV: a narrow column read from afar. Names get two lines instead of an ellipsis.
   */
  :global(:root[data-form='tv']) :is(.name, .line-text) {
    display: -webkit-box;
    white-space: normal;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }

  /* TV: logo, name, title and transport share one centre line. */
  :global(:root[data-form='tv']) .info {
    text-align: center;
  }

  :global(:root[data-form='tv']) .line {
    justify-content: center;
    flex-wrap: wrap;
    font-size: var(--font-size-md);
  }

  /*
   * TV: the column stands upright, so the player does too. A large logo on top, the name in
   * full width below it (two lines before it gets cut), the star in the top corner.
   */
  :global(:root[data-form='tv']) .top {
    grid-template-columns: 1fr auto 1fr;
    grid-template-areas:
      '. logo star'
      'info info info';
    align-items: start;
    row-gap: var(--space-4);
    --logo-size: var(--size-logo-tv);
  }

  :global(:root[data-form='tv']) .top > :global(.logo) {
    grid-area: logo;
  }

  :global(:root[data-form='tv']) .top > :global(.logo svg) {
    width: 50%;
    height: 50%;
  }

  :global(:root[data-form='tv']) .info {
    grid-area: info;
  }

  :global(:root[data-form='tv']) .save {
    grid-area: star;
    display: flex;
    justify-self: end;
  }

  :global(:root[data-form='tv']) .tree-slot {
    grid-area: 1 / 2;
    justify-self: end;
    align-self: end;
  }

  :global(:root[data-form='tv']) .name {
    font-size: var(--font-size-2xl);
    line-height: 1.2;
  }

  /*
   * TV: the focus is all a remote shows, so the focused control also takes the look a pointer
   * gives on the desktop, not only the ring.
   */
  :global(:root[data-form='tv']) .hero-btn:focus-visible:not(:disabled) {
    background: rgb(255 255 255 / 0.14);
    opacity: 1;
  }

  :global(:root[data-form='tv']) .play:focus-visible:not(:disabled) {
    transform: scale(1.05);
  }

  :global(:root:is([data-form='phone'], [data-form='tv'])) .window-group {
    margin-inline-start: auto;
  }

  /* Previous, play and next move as one group; only on TV it is a box of its own. */
  .transport {
    display: contents;
  }

  /*
   * TV: the card stands beside the list. The transport group sits on the card's centre line
   * (equal outer columns), the sleep timer at the right edge without pushing it off-centre.
   */
  :global(:root[data-form='tv']) .controls {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    gap: var(--space-3);
  }

  :global(:root[data-form='tv']) .transport {
    grid-column: 2;
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }

  :global(:root[data-form='tv']) .window-group {
    grid-column: 3;
    justify-self: end;
    margin-inline-start: 0;
  }

  :global(:root:is([data-form='phone'], [data-form='tv'])) .retry {
    min-height: var(--size-touch);
  }

  /* Narrow window: window buttons move out. */
  @media (max-width: 359px) {
    .window-group {
      display: none;
    }

    /* Narrow phones have no window buttons, only the sleep timer, and it has to stay. */
    :global(:root[data-form='phone']) .window-group {
      display: flex;
    }
  }
</style>
