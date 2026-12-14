<script lang="ts">
  import ExternalLink from '@lucide/svelte/icons/external-link';
  import Heart from '@lucide/svelte/icons/heart';
  import LoaderCircle from '@lucide/svelte/icons/loader-circle';
  import Music from '@lucide/svelte/icons/music';
  import Play from '@lucide/svelte/icons/play';
  import Search from '@lucide/svelte/icons/search';
  import { tick } from 'svelte';
  import type { AppState } from '../lib/app.svelte';
  import { groupByDay, services, songSearchUrl, type Song } from '../lib/songs';
  import { tooltip } from '../lib/tooltip';
  import StationLogo from './StationLogo.svelte';

  let { app, liked, onempty }: { app: AppState; liked: boolean; onempty: () => void } = $props();
  const t = $derived(app.t);
  const songs = $derived(liked ? app.likedSongs : app.songHistory);
  const groups = $derived(groupByDay(songs, Date.now()));
  // A TV has no browser to search in; the heart stays.
  const canSearch = $derived(app.platform.capabilities.form !== 'tv');
  // History rows sit under a day heading and show the time; liked songs have none and show both.
  const time = $derived(
    new Intl.DateTimeFormat(app.locale, { hour: '2-digit', minute: '2-digit' }),
  );
  const dayAndMonth = $derived(
    new Intl.DateTimeFormat(app.locale, { day: 'numeric', month: 'short' }),
  );
  const fullDate = $derived(new Intl.DateTimeFormat(app.locale, { dateStyle: 'full' }));
  let selected = $state.raw<Song | null>(null);
  let dialog: HTMLDialogElement;
  let failed = $state(false);
  let list = $state<HTMLUListElement>();

  function heading(day: string) {
    if (day === 'today') return t('songs.today');
    if (day === 'yesterday') return t('songs.yesterday');
    const [year, month, date] = day.split('-').map(Number);
    return fullDate.format(new Date(year!, month! - 1, date));
  }

  // Keep the keyboard and remote in the list when the focused row disappears.
  async function toggle(song: Song, index: number) {
    app.toggleLike(song);
    if (!liked) return;
    await tick();
    if (!songs.length) return onempty();
    // The liked list is one list in array order, so the neighbour has the same index.
    list
      ?.querySelector<HTMLButtonElement>(
        `[data-index="${Math.min(index, songs.length - 1)}"] [aria-pressed]`,
      )
      ?.focus();
  }

  async function chooseService(song: Song) {
    selected = song;
    failed = false;
    await tick();
    dialog.showModal();
  }

  async function search(service: (typeof services)[number]) {
    if (!selected) return;
    try {
      await app.platform.openUrl(songSearchUrl(service, selected.title));
      dialog.close();
    } catch {
      failed = true;
    }
  }
</script>

{#if !songs.length}
  <div class="empty">
    {#if liked}<Heart size={32} aria-hidden="true" />{:else}<Music
        size={32}
        aria-hidden="true"
      />{/if}
    <p>
      {liked
        ? t('songs.emptyLiked')
        : app.settings.songHistory
          ? t('songs.empty')
          : t('songs.disabled')}
    </p>
  </div>
{:else}
  <ul
    class="days"
    class:flat={liked}
    bind:this={list}
    aria-label={t(liked ? 'songs.liked' : 'songs.history')}
  >
    {#if liked}
      {#each songs as song, index (song)}
        {@render row(song, index)}
      {/each}
    {:else}
      {#each groups as group (group.day)}
        <li class="day">
          <h3>{heading(group.day)}</h3>
          <ul>
            {#each group.items as song (song)}
              {@render row(song, songs.indexOf(song))}
            {/each}
          </ul>
        </li>
      {/each}
    {/if}
  </ul>
{/if}

{#snippet row(song: Song, index: number)}
  {@const saved = app.isLiked(song)}
  {@const busy = app.songLookup === song}
  <li class="song" data-index={index}>
    <div class="body">
      <strong dir="auto">{song.title}</strong>
      <button
        class="play"
        aria-label={t('songs.play', song.title, song.station)}
        aria-busy={busy}
        onclick={() => app.playSong(song)}
      >
        {#if busy}<LoaderCircle size={14} class="spin" aria-hidden="true" />{:else}<Play
            size={14}
            fill="currentColor"
            aria-hidden="true"
          />{/if}
        <StationLogo favicon={song.favicon} logoUrl={app.platform.logoUrl} size={20} />
        <span dir="auto">{song.station}</span>
      </button>
    </div>
    <time datetime={new Date(song.heardAt).toISOString()}
      >{#if liked}<span>{dayAndMonth.format(song.heardAt)}</span>
      {/if}<span>{time.format(song.heardAt)}</span></time
    >
    {#if canSearch}
      <button
        class="icon-btn"
        aria-label={t('songs.search', song.title)}
        use:tooltip={{ text: t('songs.search', song.title) }}
        onclick={() => chooseService(song)}
      >
        <Search size={18} aria-hidden="true" />
      </button>
    {/if}
    <button
      class="icon-btn"
      aria-pressed={saved}
      aria-label={t('songs.like', song.title)}
      use:tooltip={{ text: saved ? t('songs.unlike', song.title) : t('songs.like', song.title) }}
      onclick={() => toggle(song, index)}
    >
      <Heart size={20} fill={saved ? 'currentColor' : 'none'} aria-hidden="true" />
    </button>
  </li>
{/snippet}

<dialog bind:this={dialog} aria-labelledby="song-search" aria-describedby="song-title">
  {#if selected}
    <h2 id="song-search">{t('songs.searchOn')}</h2>
    <p id="song-title" dir="auto">{selected.title}</p>
    {#each services as service}
      <button class="btn" onclick={() => search(service)}
        >{service}<ExternalLink size={16} aria-hidden="true" /></button
      >
    {/each}
    {#if failed}<p role="alert">{t('songs.error')}</p>{/if}
    <button class="btn-link" onclick={() => dialog.close()}>{t('custom.cancel')}</button>
  {/if}
</dialog>

<style>
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .days {
    display: grid;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-3) var(--space-4);
  }
  h3 {
    margin: 0;
    padding: var(--space-2) var(--space-2) var(--space-1);
    font-size: var(--font-size-sm);
    font-weight: 650;
    color: var(--text-muted);
  }
  .day ul {
    display: grid;
    gap: 2px;
  }
  .song {
    position: relative;
    display: flex;
    align-items: center;
    gap: 2px;
    border-radius: var(--radius-lg);
  }
  @media (hover: hover) {
    .song:hover {
      background: var(--surface-2);
    }
  }
  /* The focused row stays on top, so its ring is whole. */
  .song:focus-within {
    z-index: 1;
  }
  .flat {
    gap: 2px;
  }
  .body {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    justify-items: start;
    flex: 1;
    min-width: 0;
    gap: var(--space-1);
    padding: var(--space-2);
    overflow-wrap: anywhere;
    /* Title and time are plain text, so they can be selected and copied. */
    user-select: text;
  }
  strong {
    font-weight: 600;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    overflow: hidden;
  }
  time {
    flex: none;
    /* Date and time may stand on two lines, but neither breaks inside (no "09:41 / PM"). */
    text-align: end;
    padding-inline: var(--space-2);
    font-size: var(--font-size-sm);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
    user-select: text;
  }
  time span {
    display: block;
    white-space: nowrap;
  }
  .play {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    max-width: 100%;
    min-height: 32px;
    padding: 0 var(--space-3) 0 var(--space-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-pill);
    background: none;
    color: var(--text-muted);
    font-size: var(--font-size-sm);
  }
  :global(:root:is([data-form='phone'], [data-form='tv'])) .play {
    min-height: var(--size-touch);
  }
  @media (hover: hover) {
    .play:hover {
      background: var(--surface-2);
      color: var(--text);
    }
  }
  :global(:root[data-form='tv']) .play:focus-visible {
    background: var(--surface-2);
    color: var(--text);
  }
  .play span:last-child {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .play :global(.logo) {
    --logo-size: 20px;
    border-radius: var(--radius-sm);
  }
  .play :global(.spin) {
    animation: song-spin 1s linear infinite;
  }
  @keyframes song-spin {
    to {
      transform: rotate(360deg);
    }
  }
  :global(:root[data-form='tv']) strong {
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }
  dialog {
    width: min(360px, calc(100vw - var(--space-5)));
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-float);
    overflow-wrap: anywhere;
  }
  dialog[open] {
    display: grid;
    gap: var(--space-3);
  }
  dialog::backdrop {
    background: rgb(10 6 40 / 0.45);
  }
  h2 {
    font-size: var(--font-size-lg);
  }
  [role='alert'] {
    color: var(--danger);
  }
</style>
