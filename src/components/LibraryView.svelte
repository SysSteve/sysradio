<script lang="ts">
  import Heart from '@lucide/svelte/icons/heart';
  import Music from '@lucide/svelte/icons/music';
  import Radio from '@lucide/svelte/icons/radio';
  import Trash from '@lucide/svelte/icons/trash-2';
  import type { AppState } from '../lib/app.svelte';
  import FavoritesView from './FavoritesView.svelte';
  import RecentView from './RecentView.svelte';
  import SongList from './SongList.svelte';

  let { app, favorites }: { app: AppState; favorites: boolean } = $props();
  const t = $derived(app.t);
  let songs = $state(false);
  let songsButton: HTMLButtonElement;
</script>

<div class="toolbar">
  <div class="switcher" role="group" aria-label={t(favorites ? 'tabs.favorites' : 'tabs.recent')}>
    <button class="btn" aria-pressed={!songs} onclick={() => (songs = false)}>
      <Radio size={16} aria-hidden="true" />{t('songs.stations')}
    </button>
    <button bind:this={songsButton} class="btn" aria-pressed={songs} onclick={() => (songs = true)}>
      {#if favorites}<Heart size={16} aria-hidden="true" />{:else}<Music
          size={16}
          aria-hidden="true"
        />{/if}
      {t(favorites ? 'songs.liked' : 'songs.history')}
    </button>
  </div>
  {#if songs && !favorites && app.songHistory.length}
    <button
      class="btn clear"
      onclick={() => {
        app.clearSongHistory();
        songsButton.focus();
      }}><Trash size={16} aria-hidden="true" />{t('songs.clear')}</button
    >
  {/if}
</div>
{#if songs}
  <SongList {app} liked={favorites} onempty={() => songsButton.focus()} />
{:else if favorites}
  <FavoritesView {app} />
{:else}
  <RecentView {app} />
{/if}

<style>
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-3) var(--space-1);
  }
  /* TV: the shelf below needs the height. */
  :global(:root[data-form='tv']) .toolbar {
    padding-block: var(--space-1);
  }
  /* One pill with two segments. */
  .switcher {
    display: flex;
    gap: 2px;
    padding: 3px;
    border-radius: var(--radius-pill);
    background: var(--surface-2);
  }
  .switcher button {
    padding-inline: var(--space-3);
    border-color: transparent;
    border-radius: var(--radius-pill);
    background: none;
    color: var(--text-muted);
    font-size: var(--font-size-sm);
  }
  .switcher [aria-pressed='true'] {
    background: var(--brand-soft);
    border-color: var(--brand);
    color: var(--brand);
    font-weight: 650;
    box-shadow: inset 0 0 0 1px currentColor;
  }
  .clear {
    padding-inline: var(--space-3);
    border-radius: var(--radius-pill);
    font-size: var(--font-size-sm);
  }
  @media (forced-colors: active) {
    .switcher [aria-pressed='true'] {
      border: 2px solid Highlight;
    }
  }
</style>
