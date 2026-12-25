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
  import { sleeveVars } from './lib/sleeve';
  import { toLevels } from './lib/spectrum';
  import type { PlayerSnapshot, ShortcutAction } from './lib/types';
  import EqualizerView from './components/EqualizerView.svelte';
  import LibraryView from './components/LibraryView.svelte';
  import Notice from './components/Notice.svelte';
  import Sleeve from './components/Sleeve.svelte';
  import SearchView from './components/SearchView.svelte';
  import SettingsView from './components/SettingsView.svelte';
  import StageView from './components/StageView.svelte';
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
   * The stage (see `lib/ambient.ts` for the timing): the stage pill opens it on every device, a
   * TV also after minutes without input while a station plays. Give the TV stage first refusal
   * on remote input. Swallow the press that closes a layer so it cannot also stop the station.
   * Media and volume belong to the native media session.
   * Fullscreen and the wake lock belong to `app.openStage()` / `app.closeStage()`.
   */
  let stageView = $state<AmbientView>({
    visible: false,
    position: { x: 0.5, y: 0.5 },
    fading: false,
  });
  let stage = $state.raw<AmbientController | null>(null);
  let stageDialog = $state<ReturnType<typeof StageView>>();
  /** Where the focus returns to when the stage closes. */
  let focusBefore: HTMLElement | null = null;
  /** The stage was opened with the pill: the focus goes back to it, not to the active element. */
  let openedByPill = false;

  const stagePill = () => document.querySelector<HTMLElement>('.pill.stage');

  function openStageByPill() {
    if (!stage || stageView.visible) return;
    openedByPill = true;
    focusBefore = stagePill();
    stage.open();
  }

  /** Never `body`: the pill, then the start control, then the main area. */
  function restoreFocus() {
    const target = focusBefore?.isConnected ? focusBefore : (startControl() ?? stagePill());
    (target ?? document.querySelector<HTMLElement>('#inhalt'))?.focus();
  }

  $effect(() => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const controller = new AmbientController({
      enabled: caps.form === 'tv',
      fadeMs: reduced ? 0 : undefined,
      onChange: (view) => {
        const was = stageView.visible;
        if (view.visible && !was) {
          if (!openedByPill) {
            const active = document.activeElement;
            focusBefore = active instanceof HTMLElement && active !== document.body ? active : null;
          }
          openedByPill = false;
          void app.openStage();
        }
        stageView = view;
        if (was && !view.visible) {
          void app.closeStage();
          // Back where the user was, once the app is visible again.
          void tick().then(restoreFocus);
        }
      },
    });
    stage = controller;
    /** Key whose press closed the stage: its repeats and its key-up are swallowed too. */
    let swallowed: string | null = null;
    const stop = (e: Event) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const onKey = (e: KeyboardEvent) => {
      if (controller.view.visible && caps.form === 'tv') {
        if (isMediaKey(e.key)) return;
        if (stageDialog?.handleRemote(e)) {
          swallowed = e.code;
          return stop(e);
        }
      }
      if (e.repeat && (e.code === swallowed || controller.view.visible) && !isMediaKey(e.key))
        return stop(e);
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
    let byPointer = false;
    const onPointer = (e: Event) => {
      if (
        controller.view.visible &&
        e.target instanceof Element &&
        e.target.closest('[data-stage-controls]')
      )
        return;
      byPointer = controller.activity();
      if (byPointer) stop(e);
    };
    // The click that follows a tap which closed the stage (not one after a key, and not a click
    // made by a key: detail 0, already handled with its key).
    const onClick = (e: MouseEvent) => {
      if (e.detail > 0 && byPointer && controller.recentlyDismissed()) stop(e);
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
      stage = null;
      stageView = { ...stageView, visible: false, fading: false };
    };
  });
  $effect(() => {
    stage?.setPlaying(player.active);
  });
  // Closed from outside (fullscreen left, floating player on): the view follows.
  $effect(() => {
    if (!app.stageOpen && stageView.visible) stage?.close();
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
      palette: app.sleeve.palette ? { ...app.sleeve.palette } : null,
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

  // The player surface takes the colour of the station's logo.
  $effect(() => {
    app.sleeve.follow(player.station ? app.platform.logoUrl(player.station.favicon) : '');
  });
  $effect(() => {
    const root = document.documentElement.style;
    for (const [name, value] of Object.entries(sleeveVars(app.sleeve.palette?.hue ?? null))) {
      root.setProperty(name, value);
    }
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
      if (stageDialog?.back('native')) return;
      // The Back press that closes the stage (or its twin as a key event) does nothing else.
      if (stage?.view.visible) return void stage.activity();
      if (stage?.recentlyDismissed()) return;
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

<div class="frame">
  <div class="shell" class:covered={stageView.visible}>
    <Sleeve {app} labelled={caps.form === 'tv'} onstage={openStageByPill} />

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
            <span class="tab-label" class:visually-hidden={tab.iconOnly}>{t(`tabs.${tab.id}`)}</span
            >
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
</div>

{#if stageView.visible}
  <StageView bind:this={stageDialog} {app} view={stageView} onclose={() => stage?.activity()} />
{/if}

<style>
  /*
   * The frame is the container the layout asks: from a content width of 760 px the sleeve is a
   * card on the left and tabs plus list sit on the right; below that the sleeve is a band on top.
   */
  .frame {
    height: 100%;
    container: frame / inline-size;
  }

  .shell {
    display: grid;
    /* Never wider than the window: tabs and rows shrink (ellipsis) instead of pushing it out. */
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto auto minmax(0, 1fr) auto;
    height: 100%;
    /* The sleeve reaches under the status bar and takes the top inset itself. */
    padding: 0 var(--inset-right) var(--inset-bottom) var(--inset-left);
  }

  /* Under the stage nothing is painted, focused or read out. */
  .shell.covered {
    visibility: hidden;
  }

  @container frame (min-width: 760px) {
    :global(:root:not([data-form='tv'])) .shell {
      grid-template-columns: minmax(340px, 380px) minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr) auto;
      grid-template-areas:
        'sleeve tabs'
        'sleeve main'
        'sleeve banner';
      column-gap: var(--space-3);
      padding: var(--space-3) calc(var(--space-3) + var(--inset-right))
        calc(var(--space-3) + var(--inset-bottom)) calc(var(--space-3) + var(--inset-left));
    }

    :global(:root:not([data-form='tv'])) .shell > :global(.player) {
      grid-area: sleeve;
    }

    :global(:root:not([data-form='tv'])) .tabs {
      grid-area: tabs;
    }

    :global(:root:not([data-form='tv'])) main {
      grid-area: main;
    }

    :global(:root:not([data-form='tv'])) .shell > :global(.update) {
      grid-area: banner;
    }
  }

  /*
   * TV (landscape, 10-foot): the sleeve as a band across the top (about 45 % of the height), then
   * the tabs and the panel, inside the overscan margins that many TVs cut off. Independent of the
   * container query above.
   */
  :global(:root[data-form='tv']) .shell {
    grid-template-rows: auto auto minmax(0, 1fr) auto;
    padding: var(--size-tv-overscan-y) var(--size-tv-overscan-x);
  }

  /* The panel needs the height: the tab row hugs the band. */
  :global(:root[data-form='tv']) .tabs {
    padding-block: var(--space-2) var(--space-1);
  }

  /* Tabs as a row of pills; equalizer and settings sit at the end as icons. */
  .tabs {
    display: flex;
    gap: var(--space-1);
    padding: var(--space-3) var(--space-3) var(--space-2);
  }

  .tablist {
    display: flex;
    flex: 1;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
  }

  .tab {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    flex: 0 1 auto;
    min-width: 0;
    min-height: 40px;
    padding: 0 var(--space-4);
    border: 0;
    border-radius: var(--radius-pill);
    background: none;
    color: var(--text-muted);
    font-size: var(--font-size-md);
    font-weight: 600;
  }

  .tab.icon-only {
    flex: none;
    width: 40px;
    padding: 0;
  }

  /* The first icon-only tab and the ones after it stand at the end of the row. */
  .tab:not(.icon-only) + .tab.icon-only {
    margin-inline-start: auto;
  }

  :global(:root:is([data-form='phone'], [data-form='tv'])) .tab {
    min-height: var(--size-touch);
  }

  :global(:root:is([data-form='phone'], [data-form='tv'])) .tab.icon-only {
    width: var(--size-touch);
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

  /* TV: the list column is narrow and the type large; the names carry the tabs. */
  :global(:root[data-form='tv']) .tab:not(.icon-only) {
    padding: 0 var(--space-3);
  }

  :global(:root[data-form='tv']) .tab:not(.icon-only) :global(svg) {
    display: none;
  }

  /* Selected: soft brand fill and brand text; the state is also in the fill, not only the colour. */
  .tab[aria-selected='true'] {
    background: var(--brand-soft);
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

  /* A narrow frame has no room for the icons next to the names; they stay for the two icon tabs. */
  @container frame (max-width: 459px) {
    .tab:not(.icon-only) :global(svg) {
      display: none;
    }
  }

  /* A TV window this narrow is only a test or a split screen: icons only, as the names no longer fit. */
  @container frame (max-width: 639px) {
    :global(:root[data-form='tv']) .tab:not(.icon-only) {
      width: var(--size-touch);
      padding: 0;
    }
    :global(:root[data-form='tv']) .tab:not(.icon-only) :global(svg) {
      display: block;
    }
    :global(:root[data-form='tv']) .tab:not(.icon-only) .tab-label {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
    }
  }

  /* Under 360 px the row gets tighter. */
  @container frame (max-width: 359px) {
    .tabs {
      padding-inline: var(--space-2);
    }
    .tablist {
      gap: 2px;
    }
    .tab:not(.icon-only) {
      padding: 0 var(--space-3);
      font-size: var(--font-size-sm);
    }
  }
</style>
