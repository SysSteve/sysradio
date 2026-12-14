import { AudioGraph, type AudioEffects } from './audio-graph';
import { NativeEffects } from './native-effects';
import * as eq from './eq';
import { isFestiveSeason } from './festive';
import { resolveLocale, systemCountry, translator } from './i18n';
import {
  SHORTCUT_ACTIONS,
  accelerator,
  assign,
  bindingParts,
  conflictOf,
  defaultShortcuts,
} from './keybindings';
import * as lib from './library';
import { LogoPaletteCache, loadPixels } from './logo-palette';
import { SleeveState } from './sleeve-state.svelte';
import { wantsWake } from './stage';
import { NativePlayer } from './native-player.svelte';
import { Player, type AudioLike, type PlayerLike } from './player.svelte';
import type { Platform } from './platform';
import {
  addToHistory,
  restoreSongs,
  songFromTitle,
  songKey,
  SONG_HISTORY_LIMIT,
  type Song,
} from './songs';
import { CUSTOM_PREFIX } from './types';
import type {
  KeyBinding,
  LibraryData,
  ResolveErrorCode,
  Settings,
  ShortcutAction,
  Station,
  UpdateInfo,
} from './types';

export type Tab = 'favorites' | 'search' | 'recent' | 'eq' | 'settings';

/** A short notice, optionally with an "Undo" button. */
export interface Notice {
  text: string;
  undo?: () => void;
  /** Station whose tile takes the focus after "Undo" (TV shelf). */
  focusId?: string;
}

/** Input of the "add station by address" form. */
export interface CustomStationInput {
  url: string;
  name: string;
  favicon: string;
}

const VOLUME_STEP = 0.05;
/** First automatic update check after start, then every few hours. */
const UPDATE_FIRST_CHECK_MS = 3_000;
const UPDATE_INTERVAL_MS = 6 * 60 * 60 * 1000;

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'current'
  | 'checkFailed'
  | 'available'
  | 'downloading'
  | 'installing'
  | 'failed';

/** Application state of the main window, shared by all components. */
export class AppState {
  settings = $state<Settings>(structuredClone(lib.defaultSettings));
  library = $state<LibraryData>({ ...lib.emptyLibrary });
  songHistory = $state.raw<Song[]>([]);
  likedSongs = $state.raw<Song[]>([]);
  currentSong = $derived.by(() => {
    const { station, status, title } = this.player;
    return station && status === 'playing'
      ? songFromTitle(title, station.name, Date.now(), {
          stationId: station.id,
          favicon: station.favicon,
        })
      : null;
  });
  /** The song whose station is being looked up in the directory (the row shows it is busy). */
  songLookup = $state.raw<Song | null>(null);
  #songRequest = 0;
  likedTitles = $derived(new Set(this.likedSongs.map((song) => songKey(song.title))));
  tab = $state<Tab>('favorites');
  /** When the current playback started (ms since epoch; the TV band shows the time); null while stopped. */
  playingSince = $state<number | null>(null);
  notice = $state<Notice | null>(null);
  ready = $state(false);
  /** System-wide shortcuts another program already holds. */
  globalFailures = $state<ShortcutAction[]>([]);
  update = $state<UpdateInfo | null>(null);
  updateStatus = $state<UpdateStatus>('idle');
  /** 0–1 while downloading; null when the size is unknown. */
  updateProgress = $state<number | null>(null);
  /** "Later" hides the notice until the next start. */
  updateDismissed = $state(false);
  /** Sleep timer: playback stops at this time (ms since epoch); null when off. */
  sleepUntil = $state<number | null>(null);
  /** Updated every few seconds while the sleep timer runs (for the remaining minutes). */
  now = $state(Date.now());
  /** True while the holiday decorations are due (setting on automatic and within the season). */
  get festive() {
    return (
      this.platform.capabilities.festive &&
      this.settings.festive === 'auto' &&
      isFestiveSeason(new Date(this.now))
    );
  }
  #sleepTimer: ReturnType<typeof setInterval> | undefined;
  /** The stage (fullscreen clock and wave) is open. */
  stageOpen = $state(false);
  /** The window is fullscreen (phone: immersive) while the stage is open; the wake lock needs it. */
  stageFullscreen = $state(false);
  /** The stage switched fullscreen on, so closing it switches it off again (and only then). */
  #stageSetFullscreen = false;
  /** Opening is in progress: a "left fullscreen" report in this phase is the switch itself. */
  #stageEntering = false;
  #stageRun = 0;
  #stageUnlisten: (() => void) | undefined;
  #awake = false;
  /** The page is shown; a hidden window (tray, minimized) must not hold the display on. */
  pageVisible = $state(typeof document === 'undefined' || document.visibilityState !== 'hidden');
  /** Text for screen readers after drag and drop or similar silent changes. */
  announcement = $state('');
  readonly systemLanguage: string;
  readonly player: PlayerLike;
  readonly platform: Platform;
  readonly graph: AudioEffects;
  /** Colour of the player surface, taken from the logo of the current station. */
  /** Logo palettes by URL (one cache for the sleeve and the TV shelf's tiles). */
  readonly palettes = new LogoPaletteCache(loadPixels);
  readonly sleeve = new SleeveState(this.palettes);

  constructor(platform: Platform, audio: HTMLAudioElement, systemLanguage = navigator.language) {
    this.platform = platform;
    this.systemLanguage = systemLanguage;
    // Where a native player plays, equalizer and spectrum are native too; the web chain needs the <audio> element.
    this.graph = platform.native ? new NativeEffects(platform.native) : new AudioGraph(audio);
    // Re-evaluate the date hourly so the holiday season starts and ends in a running app.
    setInterval(() => (this.now = Date.now()), 3_600_000);
    const native = platform.capabilities.mediaControls === 'native' ? platform.native : null;
    this.player = native
      ? new NativePlayer(native, {
          lookup: (id) => this.findStation(id),
          artwork: (station) => platform.logoUrl(station.favicon),
        })
      : new Player(
          {
            streamUrl: (url, session) => platform.streamUrl(url, session),
            hlsUrl: (url) => platform.hlsUrl(url),
            attachHls: (el, url, onFatal) => platform.attachHls(el, url, onFatal),
          },
          audio as AudioLike,
        );
    this.player.onStart = (station) => {
      this.playingSince = Date.now();
      this.library = lib.pushRecent(this.library, station);
      this.settings.lastStationId = station.id;
      if (!lib.isCustom(station)) platform.countClick(station.id);
    };
    this.player.onPlaying = () => {
      platform.audioStarted();
      // The web chain is built on the first playback; the native one only needs the settings again.
      void this.graph.ensure().then(() => this.#applyEq());
    };
    $effect.root(() => {
      $effect(() => {
        if (!this.player.active) this.playingSince = null;
      });
    });
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        this.pageVisible = document.visibilityState !== 'hidden';
      });
    }
    // The display stays on only for an open, fullscreen stage with playback; released as soon as
    // one of the three ends (also by stop, sleep timer and error, which close nothing).
    $effect.root(() => {
      $effect(() => this.#syncAwake());
    });
    // The favourites are the queue of the native player (next/previous, also from the lock screen).
    if (native) {
      $effect.root(() => {
        $effect(() => this.player.setQueue?.(this.library.favorites));
      });
    }
  }

  get locale() {
    return resolveLocale(this.settings.language, this.systemLanguage);
  }

  get t() {
    return translator(this.locale);
  }

  get country(): string {
    return systemCountry(this.systemLanguage);
  }

  async init() {
    const [settings, library, history, likes] = await Promise.all([
      this.platform.load('settings'),
      this.platform.load('library'),
      this.platform.load('songHistory'),
      this.platform.load('likedSongs'),
    ]);
    this.settings = lib.restoreSettings(settings, lib.platformDefaults(this.platform.capabilities));
    this.library = lib.restoreLibrary(library);
    this.songHistory = restoreSongs(history, false);
    this.likedSongs = restoreSongs(likes, true);
    this.tab = this.library.favorites.length > 0 ? 'favorites' : 'search';
    // Where hardware keys or the TV remote own the volume (phone, tablet, TV): playback always runs at full, saved values stay untouched.
    this.player.setVolume(this.volumeLocked ? 1 : this.settings.volume);
    this.player.setMuted(this.volumeLocked ? false : this.settings.muted);
    this.#applyEq();
    await Promise.allSettled([
      this.platform.setCloseToTray(this.settings.closeToTray),
      this.platform.setAlwaysOnTop(this.settings.alwaysOnTop),
      this.registerGlobalShortcuts(),
    ]);
    // The native player may still be playing from before (the process outlived the web view).
    await this.player.restore?.();
    const last = this.findStation(this.settings.lastStationId);
    if (last && !this.player.active) {
      if (this.settings.resumeOnStart) this.player.play(last);
      else this.player.select(last);
    }
    this.ready = true;
    await this.platform.showUi(this.settings.mini);
    void this.refreshFavorites();
    this.#scheduleUpdateChecks();
  }

  /** Stream URLs change over time; favourites pick up the directory's current data. */
  async refreshFavorites() {
    const ids = this.library.favorites.filter((s) => !lib.isCustom(s)).map((s) => s.id);
    if (ids.length === 0) return;
    try {
      const fresh = await this.platform.byIds(ids);
      this.library = {
        favorites: lib.refreshStations(this.library.favorites, fresh),
        recent: lib.refreshStations(this.library.recent, fresh),
      };
      // The selected (not playing) station shows its fresh name and logo too.
      const current = this.player.station && fresh.find((f) => f.id === this.player.station?.id);
      if (current && !this.player.active) this.player.select(current);
    } catch {
      // Offline: the stored data still works for most stations.
    }
  }

  findStation(id: string | null): Station | undefined {
    if (!id) return undefined;
    return [...this.library.favorites, ...this.library.recent].find((s) => s.id === id);
  }

  isFavorite(id: string) {
    return lib.isFavorite(this.library, id);
  }

  toggleFavorite(station: Station) {
    if (this.isFavorite(station.id)) this.removeFavorite(station);
    else this.library = lib.addFavorite(this.library, station);
  }

  removeFavorite(station: Station) {
    const index = this.library.favorites.findIndex((s) => s.id === station.id);
    if (index < 0) return;
    this.library = lib.removeFavorite(this.library, station.id);
    this.notice = {
      text: this.t('favorites.removed', station.name),
      focusId: station.id,
      undo: () => {
        this.library = lib.addFavorite(this.library, station, index);
      },
    };
  }

  moveFavorite(id: string, delta: number) {
    this.library = lib.moveFavorite(this.library, id, delta);
    this.#announcePosition(id);
  }

  moveFavoriteTo(id: string, index: number) {
    this.library = lib.moveFavoriteTo(this.library, id, index);
    this.#announcePosition(id);
  }

  #announcePosition(id: string) {
    const index = this.library.favorites.findIndex((s) => s.id === id);
    const station = this.library.favorites[index];
    if (station) this.announcement = this.t('list.moved', station.name, index + 1);
  }

  rememberSong(song: Song) {
    this.songHistory = addToHistory(this.songHistory, song);
  }

  clearSongHistory() {
    const previous = this.songHistory;
    this.songHistory = [];
    this.notice = {
      text: this.t('songs.cleared'),
      undo: () => {
        this.songHistory = [...this.songHistory, ...previous].slice(0, SONG_HISTORY_LIMIT);
      },
    };
  }

  isLiked(song: Song) {
    return this.likedTitles.has(songKey(song.title));
  }

  toggleLike(song: Song) {
    const key = songKey(song.title);
    const index = this.likedSongs.findIndex((s) => songKey(s.title) === key);
    if (index < 0) {
      this.likedSongs = [song, ...this.likedSongs];
      this.notice = { text: this.t('songs.added', song.title) };
      return;
    }
    const removed = this.likedSongs[index]!;
    this.likedSongs = this.likedSongs.filter((_, i) => i !== index);
    this.notice = {
      text: this.t('songs.removed', song.title),
      undo: () => {
        if (this.isLiked(removed)) return;
        const songs = [...this.likedSongs];
        songs.splice(index, 0, removed);
        this.likedSongs = songs;
      },
    };
  }

  clearRecent() {
    const previous = this.library.recent;
    this.library = lib.clearRecent(this.library);
    this.notice = {
      text: this.t('recent.cleared'),
      undo: () => {
        this.library = { ...this.library, recent: previous };
      },
    };
  }

  /** Checks the address and adds (or, with `existing`, updates) an own station. */
  async saveCustomStation(
    input: CustomStationInput,
    existing?: Station,
  ): Promise<{ ok: true } | { ok: false; error: ResolveErrorCode | 'logo' }> {
    if (input.favicon.trim() && !/^https?:\/\/\S+$/i.test(input.favicon.trim())) {
      return { ok: false, error: 'logo' };
    }
    let stream;
    try {
      stream = await this.platform.resolveStream(input.url);
    } catch (e) {
      const code = String(e) as ResolveErrorCode;
      const known: ResolveErrorCode[] = [
        'invalid_url',
        'unreachable',
        'not_audio',
        'empty_playlist',
      ];
      return { ok: false, error: known.includes(code) ? code : 'unreachable' };
    }
    const station = lib.customStation(input, stream, existing?.id);
    if (existing) {
      this.library = lib.replaceStation(this.library, station);
      if (this.player.station?.id === station.id) this.player.select(station);
      this.notice = { text: this.t('custom.updated', station.name) };
    } else {
      this.library = lib.addFavorite(this.library, station);
      this.notice = { text: this.t('custom.added', station.name) };
    }
    return { ok: true };
  }

  playNeighbour(delta: 1 | -1) {
    const next = lib.neighbourFavorite(this.library, this.player.station?.id ?? null, delta);
    if (next) this.player.play(next);
  }

  /**
   * Plays the station a listed song came from. The entry only names the station: it comes from
   * local storage and may be old or changed, so the station itself is always looked up (own
   * lists first, then the directory) and never built from the entry.
   */
  async playSong(song: Song) {
    if (this.songLookup === song) return;
    // Only the latest request may act: a slow lookup must not override a later click.
    const request = ++this.#songRequest;
    this.songLookup = null;
    const id = song.stationId;
    let station = this.findStation(id ?? null);
    if (!station && id && !id.startsWith(CUSTOM_PREFIX)) {
      this.songLookup = song;
      try {
        station = (await this.platform.byIds([id])).find((s) => s.id === id);
      } catch {
        if (request === this.#songRequest) {
          this.songLookup = null;
          this.notice = { text: this.t('songs.lookupFailed') };
        }
        return;
      }
      if (request !== this.#songRequest) return;
      this.songLookup = null;
    }
    if (station) this.player.play(station);
    else this.notice = { text: this.t('songs.unavailable') };
  }

  playFavorite(id: string) {
    const station = this.findStation(id);
    if (station) this.player.play(station);
  }

  /** The device's own volume is the only one; the app neither shows nor changes its own there. */
  get volumeLocked() {
    return !this.platform.capabilities.appVolume;
  }

  setVolume(volume: number) {
    if (this.volumeLocked) return;
    this.player.setVolume(volume);
    this.settings.volume = this.player.volume;
    this.settings.muted = this.player.muted;
  }

  setMuted(muted: boolean) {
    if (this.volumeLocked) return;
    this.player.setMuted(muted);
    this.settings.muted = muted;
  }

  async setCloseToTray(enabled: boolean) {
    this.settings.closeToTray = enabled;
    await this.platform.setCloseToTray(enabled);
  }

  async setAlwaysOnTop(enabled: boolean) {
    this.settings.alwaysOnTop = enabled;
    await this.platform.setAlwaysOnTop(enabled);
  }

  async setMini(enabled: boolean) {
    this.settings.mini = enabled;
    // The floating player has no stage, and the main window is hidden behind it.
    if (enabled) await this.closeStage();
    await this.platform.setMiniMode(enabled);
  }

  /** One entry point for shortcuts, tray, media keys and the floating player. */
  run(action: ShortcutAction) {
    switch (action) {
      case 'toggle':
        return this.player.toggle();
      case 'mute':
        return this.setMuted(!this.player.muted);
      case 'volumeUp':
        return this.setVolume(this.player.volume + VOLUME_STEP);
      case 'volumeDown':
        return this.setVolume(this.player.volume - VOLUME_STEP);
      case 'next':
        return this.playNeighbour(1);
      case 'previous':
        return this.playNeighbour(-1);
      case 'mini':
        return void this.setMini(!this.settings.mini);
      case 'show':
        return void this.platform.showWindow();
    }
  }

  // --- Stage -----------------------------------------------------------------------------------

  #syncAwake() {
    const want = wantsWake({
      open: this.stageOpen,
      fullscreen: this.stageFullscreen,
      playing: this.player.status === 'playing',
      visible: this.pageVisible,
      form: this.platform.capabilities.form,
    });
    if (want === this.#awake) return;
    this.#awake = want;
    // The assertion is only a convenience: a platform that refuses must not break the stage.
    void this.platform.keepAwake(want).catch(() => {});
  }

  /** Opens the stage and takes the window to fullscreen (phone: immersive). TV stays as it is. */
  async openStage() {
    if (this.stageOpen) return;
    this.stageOpen = true;
    if (this.platform.capabilities.form === 'tv') return;
    const run = ++this.#stageRun;
    this.#stageEntering = true;
    try {
      this.#stageUnlisten = await this.platform
        .onFullscreenChange((on) => this.#onFullscreenChange(on))
        .catch(() => undefined);
      if (run !== this.#stageRun) return this.#stageUnlisten?.();
      // Already fullscreen (e.g. the user did it): the stage leaves it as it found it.
      const already = await this.platform.isFullscreen().catch(() => false);
      if (run !== this.#stageRun) return;
      if (!already) {
        this.#stageSetFullscreen = true;
        await this.platform.setFullscreen(true).catch(() => {});
      }
      if (run !== this.#stageRun) return;
      this.stageFullscreen = await this.platform.isFullscreen().catch(() => false);
    } finally {
      if (run === this.#stageRun) this.#stageEntering = false;
    }
  }

  /** Closes the stage; restores the window only if the stage had switched it to fullscreen. */
  async closeStage() {
    if (!this.stageOpen) return;
    this.stageOpen = false;
    this.stageFullscreen = false;
    this.#stageRun++;
    this.#stageEntering = false;
    this.#syncAwake();
    this.#stageUnlisten?.();
    this.#stageUnlisten = undefined;
    if (this.#stageSetFullscreen) {
      this.#stageSetFullscreen = false;
      await this.platform.setFullscreen(false).catch(() => {});
    }
  }

  #onFullscreenChange(on: boolean) {
    if (!this.stageOpen) return;
    if (on) {
      this.stageFullscreen = true;
      return;
    }
    // Reports during opening may still be the old state; later ones are the user leaving.
    if (this.#stageEntering) return;
    // Left outside the app (green button, Win+Down, Esc): nothing to restore, the stage closes too.
    this.#stageSetFullscreen = false;
    void this.closeStage();
  }

  // --- Sleep timer ---------------------------------------------------------------------------

  get sleepMinutesLeft(): number | null {
    return this.sleepUntil === null
      ? null
      : Math.max(1, Math.ceil((this.sleepUntil - this.now) / 60_000));
  }

  setSleepTimer(minutes: number | null) {
    clearInterval(this.#sleepTimer);
    this.now = Date.now();
    this.sleepUntil = minutes ? this.now + minutes * 60_000 : null;
    // The native player keeps its own clock: JS timers do not run reliably in the background.
    void this.platform.native?.setSleepTimer(this.sleepUntil).catch(() => {});
    if (!minutes) return;
    this.#sleepTimer = setInterval(() => {
      this.now = Date.now();
      if (this.sleepUntil !== null && this.now >= this.sleepUntil) {
        this.setSleepTimer(null);
        if (this.player.active) this.player.stop();
        this.notice = { text: this.t('sleep.stopped') };
      }
    }, 5_000);
  }

  // --- Updates -----------------------------------------------------------------------------

  #scheduleUpdateChecks() {
    // A store updates the app itself: nothing is scheduled.
    if (this.platform.capabilities.updates === 'none') return;
    const auto = () => {
      if (this.settings.autoUpdate) void this.checkForUpdate(false);
    };
    setTimeout(auto, UPDATE_FIRST_CHECK_MS);
    setInterval(auto, UPDATE_INTERVAL_MS);
  }

  /** `manual`: the user asked, so "up to date" and errors are shown too. */
  async checkForUpdate(manual: boolean) {
    if (this.platform.capabilities.updates === 'none') return;
    if (['checking', 'downloading', 'installing'].includes(this.updateStatus)) return;
    if (manual) this.updateStatus = 'checking';
    try {
      const found = await this.platform.checkUpdate();
      this.update = found;
      if (found) {
        this.updateStatus = 'available';
        // A skipped version stays quiet unless the user asked.
        if (manual) this.updateDismissed = false;
        else if (found.version === this.settings.skipVersion) this.updateDismissed = true;
      } else if (manual) this.updateStatus = 'current';
    } catch {
      if (manual) this.updateStatus = 'checkFailed';
    }
  }

  async installUpdate() {
    if (!this.update) return;
    this.updateStatus = 'downloading';
    this.updateProgress = 0;
    try {
      await this.platform.installUpdate((fraction) => {
        this.updateProgress = fraction;
        if (fraction === 1) this.updateStatus = 'installing';
      });
      this.updateStatus = 'installing';
    } catch {
      this.updateStatus = 'failed';
    }
  }

  /** Hides the notice for this version until a newer one comes out. */
  skipUpdate() {
    if (this.update) this.settings.skipVersion = this.update.version;
    this.updateDismissed = true;
  }

  get updateWaiting(): string | null {
    return this.update && this.updateStatus === 'available' && !this.updateDismissed
      ? this.update.version
      : null;
  }

  releaseNotesUrl(version: string) {
    return `https://github.com/SysSteve/sysradio/releases/tag/v${version}`;
  }

  // --- Equalizer ---------------------------------------------------------------------------

  #applyEq() {
    this.graph.setEq(this.settings.eq.enabled, this.settings.eq.gains);
  }

  #setEq(next: Settings['eq']) {
    this.settings.eq = next;
    this.#applyEq();
  }

  setEqEnabled(enabled: boolean) {
    this.#setEq({ ...this.settings.eq, enabled });
  }

  applyEqPreset(id: string) {
    this.#setEq({ ...eq.applyPreset(this.settings.eq, id), enabled: true });
  }

  setEqBand(index: number, db: number) {
    this.#setEq({ ...eq.setBand(this.settings.eq, index, db), enabled: true });
  }

  resetEq() {
    this.#setEq({ ...eq.applyPreset(this.settings.eq, 'flat') });
  }

  saveEqPreset(name: string) {
    this.#setEq(eq.saveCustom(this.settings.eq, name));
    this.notice = { text: this.t('eq.saved', name.trim()) };
  }

  deleteEqPreset(id: string) {
    const before = this.settings.eq;
    const preset = before.custom.find((p) => p.id === id);
    if (!preset) return;
    this.#setEq(eq.deleteCustom(before, id));
    this.notice = {
      text: this.t('eq.deleted', preset.name),
      undo: () =>
        this.#setEq({ ...this.settings.eq, custom: before.custom, presetId: before.presetId }),
    };
  }

  // --- Shortcuts ---------------------------------------------------------------------------

  keyNames() {
    const t = this.t;
    return {
      ctrl: t('keys.ctrl'),
      alt: t('keys.alt'),
      shift: t('keys.shift'),
      meta: t('keys.meta'),
      space: t('keys.space'),
    };
  }

  /** "Strg+Alt+P" for display. */
  keysLabel(binding: KeyBinding | null): string {
    return binding ? bindingParts(binding, this.keyNames(), this.platform.isMac).join('+') : '';
  }

  /** Assigns a shortcut; returns the action that lost it, if any. */
  async setShortcut(
    action: ShortcutAction,
    scope: 'local' | 'global',
    binding: KeyBinding | null,
  ): Promise<ShortcutAction | null> {
    // Plain copy: the state proxy cannot be cloned.
    const current = $state.snapshot(this.settings.shortcuts);
    const other = binding ? conflictOf(current, action, scope, binding) : null;
    this.settings.shortcuts = assign(current, action, scope, binding);
    if (scope === 'global') await this.registerGlobalShortcuts();
    return other;
  }

  async resetShortcuts() {
    this.settings.shortcuts = defaultShortcuts();
    await this.registerGlobalShortcuts();
    this.notice = { text: this.t('shortcuts.resetDone') };
  }

  async registerGlobalShortcuts() {
    const list = SHORTCUT_ACTIONS.flatMap((action) => {
      const binding = this.settings.shortcuts[action].global;
      return binding ? [{ id: action, accelerator: accelerator(binding) }] : [];
    });
    const failed = await this.platform
      .setGlobalShortcuts(list, (id) => this.run(id as ShortcutAction))
      .catch(() => list.map((s) => s.id));
    this.globalFailures = failed as ShortcutAction[];
  }

  save() {
    void this.platform.save('settings', $state.snapshot(this.settings));
    void this.platform.save('library', $state.snapshot(this.library));
  }
}
