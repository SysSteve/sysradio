<script lang="ts">
  import AudioLines from '@lucide/svelte/icons/audio-lines';
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import Pencil from '@lucide/svelte/icons/pencil';
  import Trash from '@lucide/svelte/icons/trash-2';
  import { tick, untrack } from 'svelte';
  import type { LogoPalette } from '../lib/logo-palette';
  import type { AppState } from '../lib/app.svelte';
  import { isCustom } from '../lib/library';
  import { focusAfterRemove, isActionKey, LONG_PRESS_MS } from '../lib/shelf';
  import type { Station } from '../lib/types';
  import Cover from './Cover.svelte';

  /**
   * The favourites on a TV: a shelf of cover tiles. The D-pad moves by geometry (spatial-nav);
   * OK plays. The options key (or a long OK) opens a small action bar on the tile: earlier,
   * later, remove (and edit for own stations). Left and right move between the actions, OK runs
   * one, Back closes the bar.
   */
  let {
    app,
    stations,
    label,
    onedit,
  }: {
    app: AppState;
    stations: Station[];
    label: string;
    onedit?: (station: Station) => void;
  } = $props();

  const t = $derived(app.t);
  const currentId = $derived(app.player.active ? app.player.station?.id : undefined);

  /**
   * Logo palettes (edge colour, original size) per station: the plate takes the logo's edge, light
   * plates are dimmed in the dark scheme, pixel logos stay crisp. Read one after the other, so the
   * TV is not hit by many canvas reads at once; the cache keeps them for the sleeve as well.
   */
  let palettes = $state<Record<string, LogoPalette | null>>({});
  $effect(() => {
    const todo = stations
      .filter((s) => s.favicon)
      .map((s) => ({ id: s.id, url: app.platform.logoUrl(s.favicon) }))
      .filter((x) => x.url);
    let stopped = false;
    void (async () => {
      for (const { id, url } of todo) {
        if (untrack(() => id in palettes)) continue;
        const palette = await app.palettes.get(url);
        if (stopped) return;
        palettes[id] = palette;
      }
    })();
    return () => (stopped = true);
  });

  /** The tile whose action bar is open. */
  let actingId = $state<string | null>(null);
  /** Name of the focused action: written in place of the meta line, the icons alone are terse. */
  let caption = $state('');
  let list: HTMLUListElement | undefined = $state();

  const tile = (id: string) => list?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`);
  const tileButtons = () => [...(list?.querySelectorAll<HTMLElement>('.tile-button') ?? [])];
  const actionButtons = (id: string) => [
    ...(tile(id)?.querySelectorAll<HTMLButtonElement>('.actions button') ?? []),
  ];

  /** Is this tile in the top row of the shelf (nothing above it)? */
  function firstRow(id: string): boolean {
    const top = (el?: Element | null) => el?.getBoundingClientRect().top ?? 0;
    return top(tile(id)) <= top(list?.firstElementChild) + 2;
  }

  function meta(station: Station): string {
    return [
      isCustom(station) ? t('list.custom') : station.countryCode,
      station.tags.slice(0, 2).join(', '),
    ]
      .filter(Boolean)
      .join(' · ');
  }

  // --- Keys on a tile: OK plays when released, held for a while it opens the actions ----------
  let pressedAt = 0;
  let pressTimer: ReturnType<typeof setTimeout> | undefined;
  /** The current OK press already opened the actions: its release must not play. */
  let opened = false;

  async function openActions(station: Station) {
    clearTimeout(pressTimer);
    opened = true;
    actingId = station.id;
    caption = '';
    await tick();
    (actionButtons(station.id).find((b) => !b.disabled) ?? null)?.focus();
  }

  function onTileKeydown(e: KeyboardEvent, station: Station) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Enter') {
      // The browser would play on the press itself; here it plays on the release.
      e.preventDefault();
      if (!e.repeat) {
        opened = false;
        pressedAt = performance.now();
        clearTimeout(pressTimer);
        // Some remotes send no repeats while OK is held: the timer covers them.
        pressTimer = setTimeout(() => void openActions(station), LONG_PRESS_MS);
      } else if (!opened && isActionKey(e, performance.now() - pressedAt)) {
        void openActions(station);
      }
      return;
    }
    if (e.key === 'ArrowUp' && firstRow(station.id)) {
      // Up from the first row goes to the switch above, not to whatever lies diagonally.
      const above = list?.closest('#panel')?.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (above) {
        e.preventDefault();
        above.focus();
        return;
      }
    }
    if (isActionKey(e, 0)) {
      e.preventDefault();
      void openActions(station);
    }
  }

  function onTileKeyup(e: KeyboardEvent, station: Station) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    clearTimeout(pressTimer);
    if (opened) opened = false;
    else app.player.play(station);
  }

  // --- The action bar -----------------------------------------------------------------------
  function closeActions(id: string) {
    actingId = null;
    tile(id)?.querySelector<HTMLElement>('.tile-button')?.focus();
  }

  function onBarKeydown(e: KeyboardEvent, station: Station) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeActions(station.id);
      return;
    }
    // The press that opened the bar may still be held: its repeats run nothing.
    if (e.key === 'Enter' && e.repeat) return e.preventDefault();
    const delta = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (e.key.startsWith('Arrow')) {
      // The bar keeps the arrows: no jump to a neighbouring tile.
      e.preventDefault();
      if (!delta) return;
      const buttons = actionButtons(station.id).filter((b) => !b.disabled);
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      buttons[Math.min(Math.max(at + delta, 0), buttons.length - 1)]?.focus();
    }
  }

  function onBarFocusout(e: FocusEvent) {
    const to = e.relatedTarget;
    // No target: the node moved (reordering); the bar stays. Elsewhere on the page: it closes.
    if (to instanceof Node && !(e.currentTarget as HTMLElement).parentElement?.contains(to))
      actingId = null;
  }

  async function move(station: Station, delta: number, which: 'earlier' | 'later') {
    app.moveFavorite(station.id, delta);
    await tick();
    const buttons = actionButtons(station.id);
    // At the end of the shelf this action is gone: stay on the bar with the other one.
    const same = buttons.find((b) => b.dataset.action === which && !b.disabled);
    (same ?? buttons.find((b) => !b.disabled))?.focus();
  }

  async function remove(station: Station) {
    const index = stations.findIndex((s) => s.id === station.id);
    const length = stations.length;
    actingId = null;
    app.removeFavorite(station);
    await tick();
    const next = focusAfterRemove(index, length);
    if (next === 'tabs') document.getElementById('tab-favorites')?.focus();
    else tileButtons()[next]?.focus();
  }
</script>

<ul class="shelf" aria-label={label} bind:this={list}>
  {#each stations as station, i (station.id)}
    {@const current = station.id === currentId}
    {@const acting = actingId === station.id}
    <li
      class="tile"
      class:current
      class:acting
      data-id={station.id}
      aria-posinset={i + 1}
      aria-setsize={stations.length}
    >
      <button
        class="tile-button"
        data-start-focus={i === 0 ? '' : undefined}
        aria-label={t('list.play', station.name)}
        aria-current={current ? 'true' : undefined}
        aria-describedby="shelf-info-{i}"
        onclick={() => app.player.play(station)}
        onkeydown={(e) => onTileKeydown(e, station)}
        onkeyup={(e) => onTileKeyup(e, station)}
        oncontextmenu={(e) => {
          e.preventDefault();
          void openActions(station);
        }}
      >
        <span class="art">
          <Cover
            favicon={station.favicon}
            logoUrl={app.platform.logoUrl}
            palette={palettes[station.id] ?? null}
            size="100%"
          />
          {#if current}
            <span class="badge"
              ><AudioLines size={16} aria-hidden="true" />{t('shelf.playing')}</span
            >
          {/if}
        </span>
        <span class="name">{station.name}</span>
        {#if acting && caption}
          <span class="meta caption" aria-hidden="true">{caption}</span>
        {:else}
          <span class="meta">{meta(station)}</span>
        {/if}
      </button>
      <span id="shelf-info-{i}" class="visually-hidden"
        >{t('shelf.position', i + 1, stations.length)}{current
          ? `, ${t('shelf.playing')}`
          : ''}</span
      >
      {#if acting}
        <div
          class="actions"
          role="toolbar"
          tabindex="-1"
          aria-label={t('shelf.actions', station.name)}
          data-back-closes
          onkeydown={(e) => onBarKeydown(e, station)}
          onfocusin={(e) => (caption = (e.target as HTMLElement).getAttribute('aria-label') ?? '')}
          onfocusout={onBarFocusout}
        >
          <button
            data-action="earlier"
            aria-label={t('shelf.moveEarlier')}
            disabled={i === 0}
            onclick={() => move(station, -1, 'earlier')}
          >
            <ChevronLeft size={22} aria-hidden="true" />
          </button>
          <button
            data-action="later"
            aria-label={t('shelf.moveLater')}
            disabled={i === stations.length - 1}
            onclick={() => move(station, 1, 'later')}
          >
            <ChevronRight size={22} aria-hidden="true" />
          </button>
          {#if isCustom(station) && onedit}
            <button
              data-action="edit"
              aria-label={t('list.edit', station.name)}
              onclick={() => {
                actingId = null;
                onedit(station);
              }}
            >
              <Pencil size={20} aria-hidden="true" />
            </button>
          {/if}
          <button
            data-action="remove"
            aria-label={t('shelf.remove')}
            onclick={() => remove(station)}
          >
            <Trash size={20} aria-hidden="true" />
          </button>
        </div>
      {/if}
    </li>
  {/each}
</ul>
<p class="hint">{t('shelf.actionsHint')}</p>

<style>
  /* As many columns as fit cleanly: six on a 960 px TV window with the TV type scale. */
  .shelf {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(6.5rem, 1fr));
    gap: var(--space-4) var(--space-3);
    margin: 0;
    padding: var(--space-1) var(--space-4);
    list-style: none;
  }

  .tile {
    position: relative;
    min-width: 0;
    container-type: inline-size;
  }

  .tile-button {
    display: grid;
    gap: var(--space-1);
    width: 100%;
    padding: 0;
    border: 0;
    border-radius: var(--radius-lg);
    background: none;
    color: var(--text);
    text-align: start;
  }

  /* The focus: a brand frame and a slight growth (transform only: nothing around it moves). */
  .tile-button:focus {
    scroll-margin-block: calc(var(--size-focus-tv) * 2);
  }

  .tile-button:focus-visible {
    outline: var(--size-focus-tv) solid var(--brand);
    outline-offset: var(--size-focus-tv);
    transform: scale(1.04);
  }

  @media (prefers-reduced-motion: no-preference) {
    .tile-button {
      transition: transform 0.12s ease;
    }
  }

  .art {
    position: relative;
    display: block;
    aspect-ratio: 1;
  }

  /* Text and icon: the running station is not marked by colour alone. */
  .badge {
    position: absolute;
    top: var(--space-2);
    left: var(--space-2);
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    max-width: calc(100% - var(--space-4));
    padding: 2px var(--space-2);
    border-radius: var(--radius-pill);
    background: var(--surface);
    color: var(--text);
    font-size: var(--font-size-sm);
    font-weight: 700;
    line-height: 1.3;
  }

  .name,
  .meta {
    display: block;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .name {
    white-space: nowrap;
    font-size: var(--font-size-sm);
    font-weight: 650;
    line-height: 1.25;
  }

  .meta {
    white-space: nowrap;
    font-size: var(--font-size-sm);
    color: var(--text-muted);
  }

  .meta.caption {
    color: var(--text);
    font-weight: 700;
  }

  .current .name {
    color: var(--brand);
  }

  /* The bar lies over the lower part of the cover (the tile is as wide as the cover is tall). */
  .actions {
    position: absolute;
    top: calc(100cqw - var(--size-touch));
    left: 0;
    right: 0;
    display: flex;
    gap: 2px;
    padding: 2px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    z-index: 2;
  }

  .actions button {
    flex: 1;
    display: grid;
    place-items: center;
    min-width: 0;
    height: calc(var(--size-touch) - 8px);
    padding: 0;
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--text);
  }

  .actions button:disabled {
    opacity: 0.4;
  }

  .actions button:focus-visible {
    outline: var(--size-focus-tv) solid var(--brand);
    outline-offset: calc(-1 * var(--size-focus-tv));
    background: var(--brand);
    color: var(--on-brand);
  }

  .hint {
    margin: 0;
    padding: 0 var(--space-4) var(--space-2);
    font-size: var(--font-size-sm);
    color: var(--text-muted);
  }
</style>
