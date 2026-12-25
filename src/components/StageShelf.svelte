<script lang="ts">
  import AudioLines from '@lucide/svelte/icons/audio-lines';
  import { onMount } from 'svelte';
  import type { AppState } from '../lib/app.svelte';
  import { coverPalettes } from '../lib/cover-palettes.svelte';
  import type { Station } from '../lib/types';
  import Cover from './Cover.svelte';

  let {
    app,
    onpick,
    onclose,
  }: {
    app: AppState;
    onpick: (station: Station, origin: DOMRect) => void;
    onclose: () => void;
  } = $props();

  const t = $derived(app.t);
  const stations = $derived(app.library.favorites);
  const palettes = coverPalettes(
    () => app,
    () => stations,
  );
  let row: HTMLUListElement;
  let idle: ReturnType<typeof setTimeout>;
  const buttons = () => [...row.querySelectorAll('button')];

  // Every key press while the shelf is open restarts the timer (WCAG 2.2.1: enough time).
  export function activity() {
    clearTimeout(idle);
    idle = setTimeout(onclose, 30_000);
  }

  function focus(button: HTMLButtonElement | undefined) {
    if (!button) return;
    button.focus({ preventScroll: true });
    button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    activity();
  }

  onMount(() => {
    const current = stations.findIndex((s) => s.id === app.player.station?.id);
    focus(buttons()[Math.max(0, current)]);
    return () => clearTimeout(idle);
  });

  export function move(direction: number) {
    const items = buttons();
    const index = items.findIndex((button) => button === document.activeElement);
    focus(items[(index + direction + items.length) % items.length]);
  }

  export function confirm() {
    buttons()
      .find((button) => button === document.activeElement)
      ?.click();
  }
</script>

<div class="tray" data-stage-controls>
  <div class="heading">
    <strong>{t('tabs.favorites')}</strong>
    <span>{t('stage.choose')}</span>
  </div>
  <ul bind:this={row} aria-label={t('tabs.favorites')}>
    {#each stations as station (station.id)}
      {@const current = app.player.active && app.player.station?.id === station.id}
      <li>
        <button
          type="button"
          aria-label={t('list.play', station.name)}
          aria-current={current ? 'true' : undefined}
          onclick={(event) =>
            onpick(station, event.currentTarget.querySelector('.art')!.getBoundingClientRect())}
        >
          <span class="art">
            <Cover
              favicon={station.favicon}
              logoUrl={app.platform.logoUrl}
              palette={palettes[station.favicon] ?? null}
              size="100%"
              dim="stage"
            />
          </span>
          <span class="name">{station.name}</span>
          {#if current}<AudioLines size={20} aria-hidden="true" />{/if}
        </button>
      </li>
    {/each}
  </ul>
</div>

<style>
  .tray {
    position: absolute;
    inset: auto 0 0;
    padding: var(--space-3) calc(var(--pad-x) + var(--inset-right))
      calc(var(--size-tv-overscan-y) + var(--inset-bottom) + var(--space-2))
      calc(var(--pad-x) + var(--inset-left));
    background: var(--stage-bg);
    border-top: 1px solid var(--stage-wave);
    animation: lift 340ms cubic-bezier(0.16, 0.84, 0.28, 1);
  }
  .heading,
  button {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .heading {
    justify-content: space-between;
    font-size: clamp(var(--font-size-sm), 1.8cqw, var(--font-size-xl));
  }
  .heading span {
    color: var(--stage-muted);
    font-size: 0.9em;
  }
  ul {
    display: flex;
    gap: var(--space-4);
    list-style: none;
    overflow-x: auto;
    scrollbar-width: none;
    padding: var(--space-2);
    margin: var(--space-1) calc(-1 * var(--space-2)) 0;
    scroll-padding-inline: var(--space-2);
  }
  ul::-webkit-scrollbar {
    display: none;
  }
  li {
    flex: 0 0 clamp(230px, 28cqw, 480px);
  }
  button {
    width: 100%;
    height: 100%;
    border: 1px solid var(--stage-muted);
    border-radius: var(--radius-lg);
    background: var(--stage-bg);
    padding: var(--space-2) var(--space-3);
    text-align: left;
    font-size: clamp(var(--font-size-md), 1.8cqw, var(--font-size-2xl));
    font-weight: 600;
    line-height: 1.2;
    transition:
      color 0.16s,
      background-color 0.16s;
  }
  .art {
    flex: none;
    width: clamp(44px, 10cqh, 112px);
    aspect-ratio: 1;
    --cover-radius: var(--radius-md);
  }
  .name {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  button:focus {
    outline: var(--size-focus-tv) solid var(--stage-text);
    outline-offset: var(--space-1);
    color: var(--stage-bg);
    background-color: var(--stage-text);
  }
  @keyframes lift {
    from {
      transform: translateY(36%);
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .tray {
      animation: none;
    }
    button {
      transition: none;
    }
  }
</style>
