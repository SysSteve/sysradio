<script lang="ts">
  import ExternalLink from '@lucide/svelte/icons/external-link';
  import Heart from '@lucide/svelte/icons/heart';
  import Music from '@lucide/svelte/icons/music';
  import Search from '@lucide/svelte/icons/search';
  import { tick } from 'svelte';
  import type { AppState } from '../lib/app.svelte';
  import { services, songSearchUrl, type Song } from '../lib/songs';
  import { tooltip } from '../lib/tooltip';

  let { app, liked, onempty }: { app: AppState; liked: boolean; onempty: () => void } = $props();
  const t = $derived(app.t);
  const songs = $derived(liked ? app.likedSongs : app.songHistory);
  const date = $derived(
    new Intl.DateTimeFormat(app.locale, {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }),
  );
  let selected = $state.raw<Song | null>(null);
  let dialog: HTMLDialogElement;
  let failed = $state(false);
  let list = $state<HTMLUListElement>();

  // Keep the keyboard and remote in the list when the focused row disappears.
  async function toggle(song: Song, index: number) {
    app.toggleLike(song);
    if (!liked) return;
    await tick();
    if (!songs.length) return onempty();
    const row = list?.children[Math.min(index, songs.length - 1)];
    row?.querySelector<HTMLButtonElement>('[aria-pressed]')?.focus();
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
  <ul bind:this={list} aria-label={t(liked ? 'songs.liked' : 'songs.history')}>
    {#each songs as song, index (song)}
      {@const saved = app.isLiked(song)}
      <li>
        <div class="info">
          <strong dir="auto">{song.title}</strong>
          <div class="meta">
            <span dir="auto">{song.station}</span><time
              datetime={new Date(song.heardAt).toISOString()}>{date.format(song.heardAt)}</time
            >
          </div>
        </div>
        <button
          class="icon-btn"
          aria-label={t('songs.search', song.title)}
          use:tooltip={{ text: t('songs.search', song.title) }}
          onclick={() => chooseService(song)}
        >
          <Search size={18} aria-hidden="true" />
        </button>
        <button
          class="icon-btn"
          aria-pressed={saved}
          aria-label={t('songs.like', song.title)}
          use:tooltip={{
            text: saved ? t('songs.unlike', song.title) : t('songs.like', song.title),
          }}
          onclick={() => toggle(song, index)}
        >
          <Heart size={20} fill={saved ? 'currentColor' : 'none'} aria-hidden="true" />
        </button>
      </li>
    {/each}
  </ul>
  {#if !liked}
    <button
      class="btn clear"
      onclick={() => {
        app.clearSongHistory();
        onempty();
      }}>{t('songs.clear')}</button
    >
  {/if}
{/if}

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
    padding: 0 var(--space-3) var(--space-3) var(--space-4);
  }
  li {
    display: flex;
    align-items: center;
    padding-block: var(--space-3);
  }
  li + li {
    border-top: 1px solid var(--border);
  }
  .info {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
    user-select: text;
    padding-inline-end: var(--space-2);
  }
  strong {
    font-weight: 650;
  }
  .meta {
    display: flex;
    flex-wrap: wrap;
    column-gap: var(--space-3);
    margin-top: var(--space-1);
    font-size: var(--font-size-sm);
    color: var(--text-muted);
  }
  .clear {
    margin: 0 var(--space-4) var(--space-4);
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
