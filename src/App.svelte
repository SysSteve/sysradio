<script lang="ts">
  import History from '@lucide/svelte/icons/history';
  import Search from '@lucide/svelte/icons/search';
  import Power from '@lucide/svelte/icons/power';
  import Settings from '@lucide/svelte/icons/settings';
  import SlidersVertical from '@lucide/svelte/icons/sliders-vertical';
  import Star from '@lucide/svelte/icons/star';
  import { untrack, type Component } from 'svelte';
  import type { AppState, Tab } from './lib/app.svelte';
  import { tick } from 'svelte';
  import { AmbientController, isMediaKey, type AmbientView } from './lib/ambient';
  import { goBack } from './lib/back';
  import { actionFor } from './lib/keybindings';
  import { focusables, installSpatialNav } from './lib/spatial-nav';
  import { toLevels } from './lib/spectrum';
  import type { PlayerSnapshot, ShortcutAction } from './lib/types';
  import AmbientScreen from './components/AmbientView.svelte';
  import EqualizerView from './components/EqualizerView.svelte';
  import LibraryView from './components/LibraryView.svelte';
  import Notice from './components/Notice.svelte';
  import PlayerBar from './components/PlayerBar.svelte';
  import SearchView from './components/SearchView.svelte';
  import SettingsView from './components/SettingsView.svelte';
  import UpdateBanner from './components/UpdateBanner.svelte';

  let { app }: { app: AppState } = $props();
  const t = $derived(app.t);
  const player = $derived(app.player);
  const caps = $derived(app.platform.capabilities);

  // Form of the device (desktop, phone, TV) for the styles.
  $effect.pre(() => {
    document.documentElement.dataset.form = caps.form;
  });

  /**
   * TV: the remote's D-pad moves the focus by geometry. The focus starts on the play button,
   * then falls back to the first favorite or the first control of the open tab.
   */
  function startControl(): HTMLElement | null {
    const play = document.querySelector<HTMLElement>('[data-start-focus]:not(:disabled)');
    const panel = document.getElementById('panel');
    return play ?? (panel ? (focusables(panel)[0] ?? null) : null);
  }
  $effect(() => {
    if (caps.form !== 'tv') return;
    return installSpatialNav(window, { start: startControl });
  });
  let started = false;
  $effect(() => {
    if (caps.form !== 'tv' || !app.ready || started) return;
    started = true;
    // After the first render of the restored state (station, tab).
    requestAnimationFrame(() => startControl()?.focus());
  });

  /**
   * TV ambient screen: after minutes without input while a station plays, a dark "now playing"
   * view covers the app (see `lib/ambient.ts`). The first input only wakes it: that key, tap or
   * Back is swallowed, so it neither exits the app nor stops the station. Media and volume keys
   * pass through (they belong to the native media session) and wake it as well.
   */
  let ambientView = $state<AmbientView>({
    visible: false,
    position: { x: 0.5, y: 0.5 },
    fading: false,
  });
  let ambient = $state.raw<AmbientController | null>(null);
  let focusBefore: HTMLElement | null = null;

  $effect(() => {
    if (caps.form !== 'tv') return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const controller = new AmbientController({
      enabled: true,
      fadeMs: reduced ? 0 : undefined,
      onChange: (view) => {
        const was = ambientView.visible;
        if (view.visible && !was) {
          const active = document.activeElement;
          focusBefore = active instanceof HTMLElement && active !== document.body ? active : null;
        }
        ambientView = view;
        if (was && !view.visible) {
          // Back where the user was, once the app is visible again.
          void tick().then(() =>
            (focusBefore?.isConnected ? focusBefore : startControl())?.focus(),
          );
        }
      },
    });
    ambient = controller;
    /** Key whose press woke the screen: its repeats and its key-up are swallowed too. */
    let swallowed: string | null = null;
    const stop = (e: Event) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat && e.code === swallowed) return stop(e);
      const dismissed = controller.activity();
      if (!dismissed || isMediaKey(e.key)) return;
      swallowed = e.code;
      stop(e);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== swallowed) return;
      swallowed = null;
      stop(e);
    };
    const onPointer = (e: Event) => {
      if (controller.activity()) stop(e);
    };
    // The click that follows a tap which woke the screen. Not a click made by a key (detail 0):
    // that one was already handled with its key.
    const onClick = (e: MouseEvent) => {
      if (e.detail > 0 && controller.recentlyDismissed()) stop(e);
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('click', onClick, true);
      controller.dispose();
      ambient = null;
      ambientView = { ...ambientView, visible: false, fading: false };
    };
  });
  $effect(() => {
    ambient?.setPlaying(player.active);
  });

  type TabEntry = {
    id: Tab;
    icon: Component<{ size?: number; 'aria-hidden'?: 'true' }>;
    iconOnly?: boolean;
  };
  /** Equalizer and settings are icons only: their names would not fit next to the others. */
  const ALL_TABS: TabEntry[] = [
    { id: 'favorites', icon: Star },
    { id: 'search', icon: Search },
    { id: 'recent', icon: History },
    { id: 'eq', icon: SlidersVertical, iconOnly: true },
    { id: 'settings', icon: Settings, iconOnly: true },
  ];
  const tabs = $derived(ALL_TABS.filter((tab) => tab.id !== 'eq' || caps.equalizer));
  const tabButtons: Record<string, HTMLButtonElement> = {};
  let quitButton = $state<HTMLButtonElement>();

  // Language of the document follows the UI language (screen readers, hyphenation).
  $effect(() => {
    document.documentElement.lang = app.locale;
  });

  // Persist settings and library after every change (the store batches writes).
  $effect(() => {
    if (!app.ready) return;
    JSON.stringify(app.settings);
    JSON.stringify(app.library);
    app.save();
  });

  // Tray: tooltip, play/stop entry, floating player and the favourites menu.
  $effect(() => {
    const station = player.station;
    const tooltip = !station
      ? t('tray.idle')
      : player.active && player.title
        ? `${station.name} – ${player.title}`
        : station.name;
    void app.platform
      .updateTray({
        tooltip,
        playing: player.active,
        mini: app.settings.mini,
        favorites: app.library.favorites.map((s) => ({ id: s.id, name: s.name })),
        labels: {
          play: t('player.play'),
          stop: t('player.stop'),
          favorites: t('tabs.favorites'),
          miniOn: t('player.miniOn'),
          miniOff: t('tray.miniOff'),
          show: t('tray.show'),
          quit: t('tray.quit'),
        },
      })
      .catch(() => {});
  });

  // Observe the accepted title on both players. Clearing history must not reinsert it.
  $effect(() => {
    if (!app.ready || !app.settings.songHistory) return;
    const song = app.currentSong;
    if (song) untrack(() => app.rememberSong(song));
  });
  $effect(() => {
    if (app.ready) void app.platform.save('songHistory', app.songHistory);
  });
  $effect(() => {
    if (app.ready) void app.platform.save('likedSongs', app.likedSongs);
  });

  // Events from the tray, the floating player and "now playing" from the stream proxy.
  $effect(() => {
    const offs = [
      app.platform.onTrayAction((action) => {
        if (action.action === 'play') app.playFavorite(action.id);
        else app.run(action.action);
      }),
      app.platform.onNowPlaying((e) => player.nowPlaying(e.session, e.title)),
      app.platform.onCommand((command) => {
        if (command.type === 'hello') sendSnapshot();
        else if (command.type === 'setVolume') app.setVolume(command.volume);
        else if (command.type === 'favorite') {
          if (player.station) app.toggleFavorite(player.station);
        } else app.run(command.type as ShortcutAction);
      }),
    ];
    return () => offs.forEach((off) => void off.then((fn) => fn()));
  });

  // The floating player mirrors this window's player.
  function snapshot(): PlayerSnapshot {
    const station = player.station;
    return {
      station: station ? { name: station.name, logo: app.platform.logoUrl(station.favicon) } : null,
      status: player.status,
      title: player.title,
      volume: player.volume,
      muted: player.muted,
      favorite: station ? app.isFavorite(station.id) : false,
      hasFavorites: app.library.favorites.length > 0,
      locale: app.locale,
      visualizer: app.settings.visualizer && caps.spectrum,
      festive: app.festive,
      shortcuts: $state.snapshot(app.settings.shortcuts),
      updateVersion: app.updateWaiting,
    };
  }
  function sendSnapshot() {
    app.platform.sendSnapshot(snapshot());
  }
  $effect(() => {
    snapshot();
    sendSnapshot();
  });

  // Spectrum for the floating player, only while it is shown and something plays.
  $effect(() => {
    if (
      !caps.spectrum ||
      !app.settings.mini ||
      !app.settings.visualizer ||
      app.festive ||
      player.status !== 'playing'
    )
      return;
    const buffer = new Uint8Array(128);
    const timer = setInterval(() => {
      if (app.graph.spectrum(buffer))
        app.platform.sendSpectrum(toLevels(buffer, 24, app.graph.sampleRate));
    }, 50);
    return () => clearInterval(timer);
  });

  // Media keys and the system's media overlay (Windows, macOS) via the Media Session API.
  // Where a native player exists (mobile), it owns the media controls.
  $effect(() => {
    const session = navigator.mediaSession;
    if (!session || caps.mediaControls !== 'web') return;
    const handlers: [MediaSessionAction, () => void][] = [
      ['play', () => !player.active && player.toggle()],
      ['pause', () => player.stop()],
      ['stop', () => player.stop()],
      ['nexttrack', () => app.playNeighbour(1)],
      ['previoustrack', () => app.playNeighbour(-1)],
    ];
    for (const [action, handler] of handlers) {
      try {
        session.setActionHandler(action, handler);
      } catch {
        // Action not supported by this web view.
      }
    }
  });
  $effect(() => {
    const session = navigator.mediaSession;
    if (!session || caps.mediaControls !== 'web' || typeof MediaMetadata === 'undefined') return;
    const station = player.station;
    session.playbackState = player.active ? 'playing' : 'paused';
    if (!station) return;
    const logo = app.platform.logoUrl(station.favicon);
    session.metadata = new MediaMetadata({
      title: player.title || station.name,
      artist: player.title ? station.name : t('app.name'),
      album: t('app.name'),
      artwork: logo ? [{ src: logo }] : [],
    });
  });

  // Back button (Android): close what is open, then favourites, then into the background.
  $effect(() => {
    const off = app.platform.onBack(() => {
      // The Back press that wakes the ambient screen (or its twin as a key event) does nothing else.
      if (ambient?.view.visible) return void ambient.activity();
      if (ambient?.recentlyDismissed()) return;
      goBack(document, {
        tab: app.tab,
        showFavorites: () => {
          app.tab = 'favorites';
          tabButtons.favorites?.focus();
        },
        leave: app.platform.native ? () => void app.platform.native?.moveToBack() : null,
      });
    });
    return () => void off.then((fn) => fn());
  });

  function onKeydown(e: KeyboardEvent) {
    const action = actionFor(e, app.settings.shortcuts);
    if (!action || (action === 'mini' && !caps.miniWindow)) return;
    e.preventDefault();
    app.run(action);
  }

  /** TV only: no recent-apps swipe there, so the app has to be ended from inside. */
  function quit() {
    player.stop();
    void app.platform.quit().catch(() => {});
  }

  /** TV: Left from the quit button goes back to the last tab (it is no tab itself). */
  function onQuitKeydown(e: KeyboardEvent) {
    if (e.key !== 'ArrowLeft') return;
    e.preventDefault();
    app.tab = tabs.at(-1)!.id;
    tabButtons[app.tab]?.focus();
  }

  /** Tabs pattern: arrow keys, Home and End move between tabs. */
  function onTabKeydown(e: KeyboardEvent) {
    const index = tabs.findIndex((tab) => tab.id === app.tab);
    // TV: past the last tab lies the quit button, not the first tab again.
    if (e.key === 'ArrowRight' && quitButton && e.target === tabButtons[tabs.at(-1)!.id]) {
      e.preventDefault();
      quitButton.focus();
      return;
    }
    const next =
      e.key === 'ArrowRight'
        ? (index + 1) % tabs.length
        : e.key === 'ArrowLeft'
          ? (index - 1 + tabs.length) % tabs.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? tabs.length - 1
              : -1;
    if (next < 0) return;
    e.preventDefault();
    app.tab = tabs[next]!.id;
    tabButtons[app.tab]?.focus();
  }
</script>

<svelte:window onkeydown={onKeydown} />

<div class="shell" class:covered={ambientView.visible}>
  <PlayerBar {app} paused={ambientView.visible} />

  <div class="tabs">
    <div
      class="tablist"
      role="tablist"
      aria-label={t('tabs.label')}
      tabindex="-1"
      onkeydown={onTabKeydown}
    >
      {#each tabs as tab (tab.id)}
        {@const Icon = tab.icon}
        <button
          bind:this={tabButtons[tab.id]}
          id="tab-{tab.id}"
          class="tab"
          class:icon-only={tab.iconOnly}
          title={tab.iconOnly ? t(`tabs.${tab.id}`) : undefined}
          role="tab"
          aria-selected={app.tab === tab.id}
          aria-controls="panel"
          tabindex={app.tab === tab.id ? 0 : -1}
          onclick={() => (app.tab = tab.id)}
        >
          <Icon size={18} aria-hidden="true" />
          <span class="tab-label" class:visually-hidden={tab.iconOnly}>{t(`tabs.${tab.id}`)}</span>
        </button>
      {/each}
    </div>
    {#if caps.form === 'tv'}
      <button
        bind:this={quitButton}
        class="tab icon-only"
        type="button"
        onclick={quit}
        onkeydown={onQuitKeydown}
      >
        <Power size={18} aria-hidden="true" />
        <span class="tab-label visually-hidden">{t('app.quit')}</span>
      </button>
    {/if}
  </div>

  <main id="inhalt" tabindex="-1">
    <Notice {app} />
    <div id="panel" role="tabpanel" aria-labelledby="tab-{app.tab}">
      {#if app.tab === 'favorites' || app.tab === 'recent'}
        {#key app.tab}
          <LibraryView {app} favorites={app.tab === 'favorites'} />
        {/key}
      {:else if app.tab === 'search'}
        <SearchView {app} />
      {:else if app.tab === 'eq'}
        <EqualizerView {app} />
      {:else}
        <SettingsView {app} />
      {/if}
    </div>
  </main>

  <UpdateBanner {app} />

  <p class="visually-hidden" role="status">{app.announcement}</p>
</div>

{#if ambientView.visible}
  <AmbientScreen {app} view={ambientView} />
{/if}

<style>
  .shell {
    display: grid;
    grid-template-rows: auto auto minmax(0, 1fr) auto;
    height: 100%;
    /* The player reaches under the status bar and takes the top inset itself. */
    padding: 0 var(--inset-right) var(--inset-bottom) var(--inset-left);
  }

  /* Under the ambient screen nothing is painted, focused or read out. */
  .shell.covered {
    visibility: hidden;
  }

  /*
   * TV (landscape, 10-foot): player on the left, tabs and list on the right, inside the
   * overscan margins that many TVs cut off.
   */
  :global(:root[data-form='tv']) .shell {
    grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
    grid-template-rows: auto minmax(0, 1fr) auto;
    column-gap: var(--space-5);
    padding: var(--size-tv-overscan-y) var(--size-tv-overscan-x);
  }

  :global(:root[data-form='tv']) .shell > :global(.player) {
    grid-row: 1 / -1;
    align-content: center;
    border-radius: var(--radius-lg);
  }

  .tabs {
    display: flex;
    gap: 2px;
    padding: var(--space-2) var(--space-2) 0;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
  }

  .tablist {
    display: flex;
    flex: 1;
    gap: 2px;
    min-width: 0;
  }

  .tab {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-1);
    flex: 1;
    min-width: 0;
    min-height: 40px;
    padding: 0 var(--space-1);
    border: 0;
    border-bottom: 3px solid transparent;
    border-radius: var(--radius-sm) var(--radius-sm) 0 0;
    background: none;
    color: var(--text-muted);
    font-size: var(--font-size-sm);
    font-weight: 600;
  }

  .tab.icon-only {
    flex: none;
    width: 44px;
  }

  :global(:root:is([data-form='phone'], [data-form='tv'])) .tab {
    min-height: var(--size-touch);
  }

  @media (hover: none) {
    .tab:active {
      background: var(--surface-2);
    }
  }

  @media (hover: hover) {
    .tab:hover {
      background: var(--surface-2);
      color: var(--text);
    }
  }

  :global(:root[data-form='tv']) .tab:focus-visible {
    background: var(--surface-2);
  }

  .tab[aria-selected='true'] {
    border-bottom-color: var(--brand);
    color: var(--brand);
  }

  .tab-label {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  main {
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  main:focus {
    outline: none;
  }

  /* Narrow window: icons only, the name stays available to screen readers. */
  @media (max-width: 379px) {
    .tab-label {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
    }
  }
</style>
