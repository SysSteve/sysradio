<script lang="ts">
  import Heart from '@lucide/svelte/icons/heart';
  import LoaderCircle from '@lucide/svelte/icons/loader-circle';
  import Maximize from '@lucide/svelte/icons/maximize-2';
  import Play from '@lucide/svelte/icons/play';
  import SkipBack from '@lucide/svelte/icons/skip-back';
  import SkipForward from '@lucide/svelte/icons/skip-forward';
  import Square from '@lucide/svelte/icons/square';
  import Star from '@lucide/svelte/icons/star';
  import type { AppState } from '../lib/app.svelte';
  import { ariaKeys } from '../lib/keybindings';
  import { tooltip } from '../lib/tooltip';
  import type { ShortcutAction } from '../lib/types';
  import SleepTimer from './SleepTimer.svelte';

  /**
   * The pills on the sleeve: stop/play (main), previous, next, favourite, liked song, sleep timer
   * and stage. `labelled` writes every pill's name next to its icon (TV); otherwise only the wide
   * card and the main pill on a roomy sleeve carry texts (see app.css).
   */
  let { app, labelled, onstage }: { app: AppState; labelled: boolean; onstage: () => void } =
    $props();

  const t = $derived(app.t);
  const player = $derived(app.player);
  const caps = $derived(app.platform.capabilities);
  const station = $derived(player.station);
  const favorite = $derived(station ? app.isFavorite(station.id) : false);
  const busy = $derived(player.status === 'connecting' || player.status === 'reconnecting');
  const hasFavorites = $derived(app.library.favorites.length > 0);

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
</script>

<div class="pills" class:labelled>
  <div class="group">
    <button
      class="pill main"
      data-start-focus
      aria-label={player.active ? t('player.stop') : t('player.play')}
      aria-keyshortcuts={keys('toggle')}
      disabled={!station}
      use:tooltip={tip('toggle', player.active ? t('player.stop') : t('player.play'))}
      onclick={() => player.toggle()}
    >
      {#if busy}
        <LoaderCircle size={20} class="spin" aria-hidden="true" />
      {:else if player.active}
        <Square size={18} fill="currentColor" aria-hidden="true" />
      {:else}
        <Play size={20} fill="currentColor" aria-hidden="true" />
      {/if}
      <span class="pill-text">{player.active ? t('player.stop') : t('player.play')}</span>
    </button>
    <button
      class="pill"
      aria-label={labelled ? t('player.previousShort') : t('player.previous')}
      aria-keyshortcuts={keys('previous')}
      disabled={!hasFavorites}
      use:tooltip={tip('previous', t('player.previous'))}
      onclick={() => app.run('previous')}
    >
      <SkipBack size={18} aria-hidden="true" />
      {#if labelled}<span class="pill-text" aria-hidden="true">{t('player.previousShort')}</span
        >{/if}
    </button>
    <button
      class="pill"
      aria-label={labelled ? t('player.nextShort') : t('player.next')}
      aria-keyshortcuts={keys('next')}
      disabled={!hasFavorites}
      use:tooltip={tip('next', t('player.next'))}
      onclick={() => app.run('next')}
    >
      <SkipForward size={18} aria-hidden="true" />
      {#if labelled}<span class="pill-text" aria-hidden="true">{t('player.nextShort')}</span>{/if}
    </button>
  </div>

  <div class="group">
    <button
      class="pill"
      aria-label={t('player.favorite')}
      aria-pressed={favorite}
      disabled={!station}
      use:tooltip={{ text: t('player.favoriteAdd') }}
      onclick={() => station && app.toggleFavorite(station)}
    >
      <Star size={18} fill={favorite ? 'currentColor' : 'none'} aria-hidden="true" />
      <span class="pill-text">{t('player.favorite')}</span>
    </button>
    {#if app.currentSong}
      {@const song = app.currentSong}
      {@const liked = app.isLiked(song)}
      <button
        class="pill"
        aria-label={t('songs.like', song.title)}
        aria-pressed={liked}
        use:tooltip={{
          text: liked ? t('songs.unlike', song.title) : t('songs.like', song.title),
        }}
        onclick={() => app.toggleLike(song)}
      >
        <Heart size={18} fill={liked ? 'currentColor' : 'none'} aria-hidden="true" />
        <span class="pill-text">{t('songs.likeShort')}</span>
      </button>
    {/if}
    <SleepTimer {app} {labelled} />
    <button
      class="pill stage"
      aria-label={t('player.stageOpen')}
      aria-haspopup="dialog"
      use:tooltip={{ text: t('player.stageOpen') }}
      onclick={onstage}
    >
      <Maximize size={18} aria-hidden="true" />
      <span class="pill-text">{t('player.stage')}</span>
    </button>
  </div>
</div>

<style>
  .pills {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) 4px;
    min-width: 0;
  }

  /* Narrow window: both groups flow as one row. */
  .group {
    display: contents;
  }

  /* On the card the pills stand in two rows: transport, then the rest. */
  @container frame (min-width: 760px) {
    :global(:root:not([data-form='tv'])) .pills {
      display: grid;
      gap: var(--space-2);
    }
    :global(:root:not([data-form='tv'])) .group {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2) 6px;
    }
  }

  /* TV: all pills carry their names, in one row across the band. */
  :global(:root[data-form='tv']) .pills {
    gap: var(--space-2) 4px;
  }

  :global(:root[data-form='tv']) .pills :global(.pill) {
    padding-inline: 8px;
    gap: 4px;
  }

  /* Keep the stage button on the same row with long labels on small TV viewports. */
  @container sleeve (max-width: 920px) {
    :global(:root[data-form='tv']) .pills :global(.pill) {
      padding-inline: var(--space-1);
    }
  }

  /* A sleeve too narrow for one row of seven pills plus the main pill's text: transport on top, the rest below. */
  @container sleeve (max-width: 383px) {
    .pills {
      display: grid;
      gap: var(--space-2);
    }
    .group {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2) 4px;
    }
  }
</style>
