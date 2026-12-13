<script lang="ts">
  import type { AmbientView } from '../lib/ambient';
  import type { AppState } from '../lib/app.svelte';
  import StationLogo from './StationLogo.svelte';

  /**
   * TV ambient screen: dark, dim, almost static. Only station and title, no controls. The
   * App's input handling dismisses it (any key) and moves the block (`view.position`).
   */
  let { app, view }: { app: AppState; view: AmbientView } = $props();

  const t = $derived(app.t);
  const player = $derived(app.player);
  const station = $derived(player.station);
  /** The song title, or the connection state while there is none yet. */
  const line = $derived(
    player.status === 'connecting'
      ? t('player.connecting')
      : player.status === 'reconnecting'
        ? t('player.reconnecting')
        : player.status === 'playing'
          ? player.title
          : '',
  );

  /** The same rule as the player's: song titles are read out only when the user wants it. */
  const announcement = $derived(
    player.status === 'playing' && player.title && app.settings.announceTitles
      ? t('player.nowPlaying', player.title)
      : '',
  );

  let dialog: HTMLDialogElement | undefined = $state();
  // A modal dialog sits above anything else in the top layer (an open dialog of the app) and
  // makes the rest of the page inert for assistive technology.
  $effect(() => {
    if (dialog && !dialog.open) dialog.showModal();
  });
</script>

<dialog
  bind:this={dialog}
  class="ambient"
  aria-label={t('ambient.label')}
  data-testid="ambient"
  oncancel={(e) => e.preventDefault()}
>
  <div class="field">
    <div
      class="block"
      class:fading={view.fading}
      style:--x={view.position.x}
      style:--y={view.position.y}
    >
      <div class="logo">
        <StationLogo favicon={station?.favicon} logoUrl={app.platform.logoUrl} size={112} />
      </div>
      <p class="name">{station?.name ?? ''}</p>
      {#if line}<p class="line">{line}</p>{/if}
    </div>
  </div>
  <p class="visually-hidden" role="status">{announcement}</p>
</dialog>

<style>
  .ambient {
    position: fixed;
    inset: 0;
    width: 100%;
    max-width: none;
    height: 100%;
    max-height: none;
    margin: 0;
    padding: 0;
    border: 0;
    background: var(--ambient-bg);
    color: var(--ambient-text);
    overflow: hidden;
  }

  .ambient::backdrop {
    background: var(--ambient-bg);
  }

  /* The safe area: inside the TV's overscan margins, with room around the block. */
  .field {
    position: absolute;
    inset: calc(var(--size-tv-overscan-y) + var(--space-5))
      calc(var(--size-tv-overscan-x) + var(--space-5));
  }

  /*
   * The block sits at a fraction of the field on each axis. Moving it back by the same fraction
   * of its own size keeps it inside the field at every position.
   */
  .block {
    position: absolute;
    left: calc(var(--x) * 100%);
    top: calc(var(--y) * 100%);
    transform: translate(calc(var(--x) * -100%), calc(var(--y) * -100%));
    display: grid;
    justify-items: center;
    gap: var(--space-3);
    width: max-content;
    max-width: 55%;
    text-align: center;
    transition: opacity 0.5s ease;
    animation: ambient-in 1s ease both;
  }

  .block.fading {
    opacity: 0;
  }

  /* The logo's own light surface would be the brightest thing on the screen. */
  .logo {
    opacity: 0.5;
  }

  .name,
  .line {
    margin: 0;
    overflow-wrap: anywhere;
  }

  .name {
    font-size: var(--font-size-xl);
    font-weight: 600;
    color: var(--ambient-text);
  }

  .line {
    font-size: var(--font-size-md);
    color: var(--ambient-muted);
  }

  @keyframes ambient-in {
    from {
      opacity: 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .block {
      transition: none;
      animation: none;
    }
  }
</style>
