<script lang="ts">
  import Heart from '@lucide/svelte/icons/heart';
  import Music from '@lucide/svelte/icons/music';
  import Radio from '@lucide/svelte/icons/radio';
  import type { AppState } from '../lib/app.svelte';
  import FavoritesView from './FavoritesView.svelte';
  import RecentView from './RecentView.svelte';
  import SongList from './SongList.svelte';

  let { app, favorites }: { app: AppState; favorites: boolean } = $props();
  const t = $derived(app.t);
  let songs = $state(false);
  let songsButton: HTMLButtonElement;
</script>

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
{#if songs}
  <SongList {app} liked={favorites} onempty={() => songsButton.focus()} />
{:else if favorites}
  <FavoritesView {app} />
{:else}
  <RecentView {app} />
{/if}

<style>
  .switcher {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-3) var(--space-1);
  }
  .switcher button {
    padding-inline: var(--space-3);
    border-radius: var(--radius-pill);
    font-size: var(--font-size-sm);
  }
  .switcher [aria-pressed='true'] {
    background: var(--brand-soft);
    border-color: var(--brand);
    color: var(--brand);
    box-shadow: inset 0 0 0 1px currentColor;
  }
  @media (forced-colors: active) {
    .switcher [aria-pressed='true'] {
      border: 2px solid Highlight;
    }
  }
</style>
