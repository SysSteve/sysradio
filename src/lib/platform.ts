import type { NativeMedia } from './native-media';
import type { AudioLike } from './player.svelte';
import type { Update } from '@tauri-apps/plugin-updater';
import { sampleFacets, sampleStations } from './samples';
import type {
  Facet,
  NowPlayingEvent,
  PlayerCommand,
  PlayerSnapshot,
  ResolvedStream,
  SearchQuery,
  Station,
  TrayAction,
  TrayState,
  UpdateInfo,
} from './types';
import { isNewerVersion } from './version';

/** A system-wide shortcut to register. */
export interface GlobalShortcut {
  id: string;
  accelerator: string;
}

/** What this device and build can do; the UI shows only what is available. */
export interface Capabilities {
  form: 'desktop' | 'phone' | 'tv';
  tray: boolean;
  /** Initial value of "close to tray" (Linux: off, many desktops have no tray). */
  closeToTrayDefault: boolean;
  miniWindow: boolean;
  alwaysOnTop: boolean;
  autostart: boolean;
  /** `wayland`: the compositor does not allow system-wide shortcuts, point to system settings. */
  globalShortcuts: 'yes' | 'no' | 'wayland';
  /** The shortcut editor needs a hardware keyboard. */
  keyboardShortcuts: boolean;
  /**
   * `notify`: only tell about a new version (deb, rpm, mobile); `install`: download and restart;
   * `none`: a store updates the app (no check, no update UI).
   */
  updates: 'install' | 'notify' | 'none';
  equalizer: boolean;
  spectrum: boolean;
  /** `web`: the UI feeds the Media Session API; `native`: a native player does. */
  mediaControls: 'web' | 'native';
  /** The app has its own volume and mute; where hardware keys or the TV remote set it, it has not. */
  appVolume: boolean;
  /** Holiday decorations (winter scene, snow). Off on TV: too heavy for weak sticks. */
  festive: boolean;
}

/** The full desktop feature set (Windows, macOS, a plain browser). */
export const DESKTOP_CAPABILITIES: Capabilities = {
  form: 'desktop',
  tray: true,
  closeToTrayDefault: true,
  miniWindow: true,
  alwaysOnTop: true,
  autostart: true,
  globalShortcuts: 'yes',
  keyboardShortcuts: true,
  updates: 'install',
  equalizer: true,
  spectrum: true,
  mediaControls: 'web',
  appVolume: true,
  festive: true,
};

/** Phone or TV: none of the desktop window features. */
const MOBILE_CAPABILITIES: Capabilities = {
  ...DESKTOP_CAPABILITIES,
  tray: false,
  closeToTrayDefault: false,
  miniWindow: false,
  alwaysOnTop: false,
  autostart: false,
  globalShortcuts: 'no',
  keyboardShortcuts: false,
  updates: 'notify',
  appVolume: false,
};

/** TV: the mobile set without the holiday animation (too heavy for weak sticks). */
const TV_CAPABILITIES: Capabilities = {
  ...MOBILE_CAPABILITIES,
  form: 'tv',
  festive: false,
};

/** `?simulate=phone|tv|store|wayland|notify` in the browser variant; anything else changes nothing. */
export function simulatedCapabilities(search: string): Capabilities {
  switch (new URLSearchParams(search).get('simulate')) {
    case 'phone':
      return { ...MOBILE_CAPABILITIES, form: 'phone' };
    case 'tv':
      return TV_CAPABILITIES;
    case 'store':
      return { ...TV_CAPABILITIES, updates: 'none' };
    case 'wayland':
      return { ...DESKTOP_CAPABILITIES, globalShortcuts: 'wayland' };
    case 'notify':
      return { ...DESKTOP_CAPABILITIES, updates: 'notify' };
    default:
      return DESKTOP_CAPABILITIES;
  }
}

export type OsFamily = 'windows' | 'macos' | 'linux' | 'android' | 'ios';

/**
 * The hardware back button for the page (Android). With the native player it comes as the media
 * plugin's `back` event: Tauri's own event (`onBackButtonPress`) reaches the page only in the
 * first activity of the process, not in one Android builds anew (density or font changes, after
 * it destroyed the first one). Without the plugin, Tauri's event; elsewhere there is none.
 */
export function backButton(
  os: OsFamily,
  native: NativeMedia | null,
  tauriBack: (handler: () => void) => Promise<() => void>,
): (handler: () => void) => Promise<() => void> {
  if (os !== 'android') return async () => () => {};
  if (native) return (handler) => native.onBack(handler);
  return tauriBack;
}

export function osFamily(userAgent: string): OsFamily {
  if (/Android/i.test(userAgent)) return 'android';
  if (/iPhone|iPad|iPod/i.test(userAgent)) return 'ios';
  if (/Windows/i.test(userAgent)) return 'windows';
  if (/Mac/i.test(userAgent)) return 'macos';
  return 'linux';
}

/** Capabilities of the real app from the OS, the bundle type and the shell's `platform_info`. */
export function tauriCapabilities(input: {
  os: OsFamily;
  /** `getBundleType()`; null when it could not be read (development build). */
  bundle: string | null;
  wayland: boolean;
  /** Linux: the shell offers the media keys and widget itself (WebKitGTK without its own player). */
  nativeMediaControls?: boolean;
  /** Set by the native media plugin on mobile (Fire TV, Android TV). */
  tv?: boolean;
  /** Set by the native media plugin: the build was re-signed by a store, which updates it. */
  store?: boolean;
}): Capabilities {
  const { os, bundle, wayland } = input;
  if (os === 'android' || os === 'ios') {
    // The native player (Android: Media3, iOS: AVPlayer) owns the media controls. On Android
    // it also carries equalizer and spectrum as an audio stage; iOS has neither for now.
    const effects = os === 'android';
    return {
      ...(input.tv ? TV_CAPABILITIES : MOBILE_CAPABILITIES),
      form: input.tv ? 'tv' : 'phone',
      equalizer: effects,
      spectrum: effects,
      mediaControls: 'native',
      updates: input.store ? 'none' : 'notify',
    };
  }
  const packaged = bundle === 'deb' || bundle === 'rpm' || bundle === 'pacman';
  // Linux without a readable bundle type (running from the source tree) cannot install either.
  const notify = packaged || (os === 'linux' && bundle === null);
  return {
    ...DESKTOP_CAPABILITIES,
    closeToTrayDefault: os !== 'linux',
    globalShortcuts: os === 'linux' && wayland ? 'wayland' : 'yes',
    updates: notify ? 'notify' : 'install',
    mediaControls: os === 'linux' && input.nativeMediaControls ? 'native' : 'web',
  };
}

/**
 * Everything the UI needs from the desktop shell. `tauriPlatform` is the real app;
 * `browserPlatform` runs the same UI in a plain browser (development, Playwright tests,
 * screenshots) with sample stations and a quiet generated sample tune.
 */
export interface Platform {
  kind: 'tauri' | 'browser';
  isMac: boolean;
  capabilities: Capabilities;
  /** Native player of the mobile shell (Android, iOS); null where the web view plays. */
  native: NativeMedia | null;
  /** TV: ends the app (task and process); the caller stops playback first. A no-op elsewhere. */
  quit(): Promise<void>;
  /** Hardware back button (Android); a no-op elsewhere. Returns the unsubscribe function. */
  onBack(handler: () => void): Promise<() => void>;
  /** Playable URL for a plain stream; `session` tags the "now playing" events. */
  streamUrl(url: string, session: string): string;
  /** Proxied URL of an HLS playlist. */
  hlsUrl(url: string): string;
  attachHls(audio: AudioLike, playlistUrl: string, onFatal: () => void): Promise<() => void>;
  /** Proxied logo URL, or '' when the station has no usable logo. */
  logoUrl(favicon: string): string;
  search(query: SearchQuery): Promise<Station[]>;
  byIds(ids: string[]): Promise<Station[]>;
  countries(): Promise<Facet[]>;
  languages(): Promise<Facet[]>;
  /** Checks a stream address; rejects with an error code (`invalid_url`, …). */
  resolveStream(url: string): Promise<ResolvedStream>;
  countClick(id: string): void;
  /** Audio is coming out (Windows: name the mixer entry after the app). */
  audioStarted(): void;
  load<T>(key: string): Promise<T | undefined>;
  save(key: string, value: unknown): Promise<void>;
  onNowPlaying(handler: (event: NowPlayingEvent) => void): Promise<() => void>;
  onTrayAction(handler: (action: TrayAction) => void): Promise<() => void>;
  updateTray(state: TrayState): Promise<void>;
  setCloseToTray(enabled: boolean): Promise<void>;
  setAlwaysOnTop(enabled: boolean): Promise<void>;
  /** The UI is ready: show the window of the stored mode. */
  showUi(mini: boolean): Promise<void>;
  /** Floating player on (main window hidden) or off. */
  setMiniMode(enabled: boolean): Promise<void>;
  /** Hides the current window to the tray. */
  hideWindow(): Promise<void>;
  showWindow(): Promise<void>;
  /** Registers system-wide shortcuts (replacing earlier ones); returns the ids that failed. */
  setGlobalShortcuts(list: GlobalShortcut[], handler: (id: string) => void): Promise<string[]>;
  getAutostart(): Promise<boolean>;
  setAutostart(enabled: boolean): Promise<void>;
  version(): Promise<string>;
  /** Asks for a newer signed release; null when up to date. */
  checkUpdate(): Promise<UpdateInfo | null>;
  /** Downloads and installs the update found last, then restarts SysRadio. */
  installUpdate(onProgress: (fraction: number | null) => void): Promise<void>;
  /** Opens a web page in the default browser (only allowed addresses). */
  openUrl(url: string): Promise<void>;
  /** Main window → floating player. */
  sendSnapshot(snapshot: PlayerSnapshot): void;
  sendSpectrum(levels: number[]): void;
  onCommand(handler: (command: PlayerCommand) => void): Promise<() => void>;
  /** Floating player ← main window. */
  onSnapshot(handler: (snapshot: PlayerSnapshot) => void): Promise<() => void>;
  onSpectrum(handler: (levels: number[]) => void): Promise<() => void>;
  sendCommand(command: PlayerCommand): void;
  /** Stage: window fullscreen (desktop, browser) or immersive mode (phone). Never rejects for a refusal. */
  setFullscreen(on: boolean): Promise<void>;
  isFullscreen(): Promise<boolean>;
  /** Fullscreen changed, also from outside the app (green button, Win+Down, Esc in the browser). */
  onFullscreenChange(handler: (on: boolean) => void): Promise<() => void>;
  /** Keeps the display on (stage open in fullscreen while playing); `false` releases it again. */
  keepAwake(on: boolean): Promise<void>;
}

/** The three fullscreen functions of [`Platform`]. */
export type FullscreenControl = Pick<
  Platform,
  'setFullscreen' | 'isFullscreen' | 'onFullscreenChange'
>;

/** The part of a Tauri window the desktop fullscreen needs (the real window has more). */
export interface FullscreenWindow {
  setFullscreen(on: boolean): Promise<void>;
  isFullscreen(): Promise<boolean>;
  onResized(handler: () => void): Promise<() => void>;
}

/**
 * Desktop: the window's own fullscreen. Tauri has no event for it, so a resize asks again and
 * only a real change is reported (a resize while dragging is not one).
 */
export function desktopFullscreen(win: FullscreenWindow): FullscreenControl {
  return {
    setFullscreen: (on) => win.setFullscreen(on),
    isFullscreen: () => win.isFullscreen(),
    async onFullscreenChange(handler) {
      let last = await win.isFullscreen();
      let asked = 0;
      return win.onResized(() => {
        const mine = ++asked;
        void win.isFullscreen().then(
          (on) => {
            // A newer resize asked after this one; its answer is the current one.
            if (mine !== asked || on === last) return;
            last = on;
            handler(on);
          },
          () => {},
        );
      });
    },
  };
}

/** Phone and tablet: fullscreen is the native immersive mode (system bars hidden), nothing without the plugin. */
export function mobileFullscreen(
  native: Pick<NativeMedia, 'setImmersive'> | null,
): FullscreenControl {
  let immersive = false;
  const handlers = new Set<(on: boolean) => void>();
  return {
    async setFullscreen(on) {
      if (!native) return;
      await native.setImmersive(on);
      if (on === immersive) return;
      immersive = on;
      for (const handler of [...handlers]) handler(on);
    },
    isFullscreen: async () => immersive,
    async onFullscreenChange(handler) {
      handlers.add(handler);
      return () => void handlers.delete(handler);
    },
  };
}

function proxied(base: string, token: string, path: string, params: Record<string, string>) {
  const query = new URLSearchParams({ t: token, ...params });
  return `${base}${path}?${query}`;
}

function isWebUrl(url: string) {
  return /^https?:\/\//i.test(url);
}

const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);

/** hls.js for web views with Media Source Extensions; native HLS (Safari) as fallback. */
async function attachHls(audio: AudioLike, url: string, onFatal: () => void): Promise<() => void> {
  const { default: Hls } = await import('hls.js');
  const media = audio as unknown as HTMLMediaElement;
  if (!Hls.isSupported()) {
    media.src = url;
    return () => {};
  }
  const hls = new Hls({ enableWorker: true, lowLatencyMode: false, backBufferLength: 30 });
  hls.on(Hls.Events.ERROR, (_event, data) => {
    if (data.fatal) onFatal();
  });
  hls.loadSource(url);
  hls.attachMedia(media);
  return () => hls.destroy();
}

export async function tauriPlatform(): Promise<Platform> {
  const { invoke } = await import('@tauri-apps/api/core');
  const { listen, emitTo } = await import('@tauri-apps/api/event');
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  const { getVersion, getBundleType, onBackButtonPress } = await import('@tauri-apps/api/app');
  const { load } = await import('@tauri-apps/plugin-store');
  const opener = await import('@tauri-apps/plugin-opener');
  const os = osFamily(navigator.userAgent);
  const bundle = await getBundleType().then(
    (type) => String(type),
    () => null,
  );
  const info =
    os === 'linux'
      ? await invoke<{ wayland: boolean; nativeMediaControls: boolean }>('platform_info').catch(
          () => null,
        )
      : null;
  // The native player exists on Android and iOS (the plugin answers `deviceInfo`: TV or not).
  // Without an answer the web view plays itself (foreground only) instead of showing a dead player.
  let native =
    os === 'android' || os === 'ios'
      ? (await import('./native-media-tauri')).tauriNativeMedia()
      : null;
  const device = native ? await native.deviceInfo().catch(() => null) : null;
  if (native && !device) native = null;
  const capabilities = tauriCapabilities({
    os,
    bundle,
    wayland: info?.wayland ?? false,
    nativeMediaControls: info?.nativeMediaControls ?? false,
    tv: device?.tv ?? false,
    store: device?.distribution === 'store',
  });
  // Desktop-only plugins are loaded where the capability exists (the mobile shell does not
  // even register them).
  const loadAutostart = () => import('@tauri-apps/plugin-autostart');
  const loadShortcuts = () => import('@tauri-apps/plugin-global-shortcut');
  const loadUpdater = () => import('@tauri-apps/plugin-updater');
  const loadProcess = () => import('@tauri-apps/plugin-process');
  let pendingUpdate: Update | null = null;

  // The shell answers as soon as it is up; retry briefly in case the window was faster.
  let proxy: { base: string; token: string } | null = null;
  for (let attempt = 0; !proxy; attempt++) {
    try {
      proxy = await invoke<{ base: string; token: string }>('proxy_info');
    } catch (e) {
      if (attempt >= 20) throw e;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  // iOS may take the proxy's socket back while the app is suspended; the shell then starts it
  // again, usually on another port and always with a new token, and says so.
  let { base, token } = proxy;
  void listen<{ base: string; token: string }>('proxy-changed', (e) => {
    ({ base, token } = e.payload);
  });
  const store = await load('sysradio.json', { defaults: {}, autoSave: 300 });
  const win = getCurrentWindow();
  // Desktop windows go fullscreen themselves; on a phone it is the native immersive mode.
  const fullscreen =
    os === 'android' || os === 'ios' ? mobileFullscreen(native) : desktopFullscreen(win);
  const listenTo = <T>(event: string, handler: (payload: T) => void) =>
    listen<T>(event, (e) => handler(e.payload));

  return {
    kind: 'tauri',
    isMac,
    capabilities,
    native,
    onBack: backButton(os, native, async (handler) => {
      const listener = await onBackButtonPress(handler);
      return () => void listener.unregister();
    }),
    streamUrl: (url, session) => proxied(base, token, '/stream', { u: url, s: session }),
    hlsUrl: (url) => proxied(base, token, '/hls', { u: url }),
    attachHls,
    logoUrl: (favicon) => (isWebUrl(favicon) ? proxied(base, token, '/logo', { u: favicon }) : ''),
    search: (search) => invoke<Station[]>('search_stations', { search }),
    byIds: (ids) => invoke<Station[]>('stations_by_id', { ids }),
    countries: () => invoke<Facet[]>('directory_countries'),
    languages: () => invoke<Facet[]>('directory_languages'),
    resolveStream: (url) => invoke<ResolvedStream>('resolve_stream', { url }),
    countClick: (id) => void invoke('count_click', { id }).catch(() => {}),
    audioStarted: () => void invoke('audio_started').catch(() => {}),
    load: (key) => store.get(key),
    save: (key, value) => store.set(key, value),
    onNowPlaying: (handler) => listenTo('now-playing', handler),
    onTrayAction: (handler) => listenTo('tray-action', handler),
    updateTray: (tray) => invoke('update_tray', { tray }),
    setCloseToTray: (enabled) => invoke('set_close_to_tray', { enabled }),
    setAlwaysOnTop: async (enabled) => {
      if (capabilities.alwaysOnTop) await win.setAlwaysOnTop(enabled);
    },
    showUi: (mini) => invoke('show_ui', { mini }),
    setMiniMode: (enabled) => invoke('set_mini_mode', { enabled }),
    hideWindow: () => invoke('hide_window'),
    quit: async () => {
      // The store saves 300 ms after the last write and the native quit kills the process soon
      // after, so write it out first. A failed flush must not keep the app open.
      await store.save().catch(() => {});
      await native?.quit();
    },
    showWindow: () => invoke('show_current_window'),
    async setGlobalShortcuts(list, handler) {
      // Not available (mobile) or not allowed by the compositor (Wayland): all of them fail.
      if (capabilities.globalShortcuts !== 'yes') return list.map(({ id }) => id);
      const shortcuts = await loadShortcuts();
      await shortcuts.unregisterAll().catch(() => {});
      const failed: string[] = [];
      for (const { id, accelerator } of list) {
        try {
          await shortcuts.register(accelerator, (event) => {
            if (event.state === 'Pressed') handler(id);
          });
        } catch {
          failed.push(id);
        }
      }
      return failed;
    },
    getAutostart: async () =>
      capabilities.autostart ? (await loadAutostart()).isEnabled() : false,
    async setAutostart(enabled) {
      if (!capabilities.autostart) return;
      const autostart = await loadAutostart();
      await (enabled ? autostart.enable() : autostart.disable());
    },
    version: () => getVersion(),
    openUrl: (url) => opener.openUrl(url),
    async checkUpdate() {
      if (capabilities.updates === 'none') return null;
      if (capabilities.updates === 'notify') {
        const release = await invoke<UpdateInfo>('latest_release');
        return isNewerVersion(release.version, await getVersion()) ? release : null;
      }
      pendingUpdate = await (await loadUpdater()).check();
      return pendingUpdate
        ? { version: pendingUpdate.version, notes: pendingUpdate.body ?? '' }
        : null;
    },
    async installUpdate(onProgress) {
      if (!pendingUpdate) throw new Error('no update to install');
      let total = 0;
      let done = 0;
      await pendingUpdate.downloadAndInstall((event) => {
        if (event.event === 'Started') total = event.data.contentLength ?? 0;
        else if (event.event === 'Progress') {
          done += event.data.chunkLength;
          onProgress(total > 0 ? Math.min(1, done / total) : null);
        } else onProgress(1);
      });
      // Windows: the installer has already closed SysRadio and starts it again itself.
      await (await loadProcess()).relaunch();
    },
    sendSnapshot: (snapshot) => void emitTo('mini', 'player-snapshot', snapshot).catch(() => {}),
    sendSpectrum: (levels) => void emitTo('mini', 'player-spectrum', levels).catch(() => {}),
    onCommand: (handler) => listenTo('player-command', handler),
    onSnapshot: (handler) => listenTo('player-snapshot', handler),
    onSpectrum: (handler) => listenTo('player-spectrum', handler),
    sendCommand: (command) => void emitTo('main', 'player-command', command).catch(() => {}),
    ...fullscreen,
    // Mobile: the media plugin sets the window flag; desktop: the shell holds a system assertion.
    keepAwake: (on) =>
      os === 'android' || os === 'ios'
        ? (native?.setKeepAwake(on) ?? Promise.resolve())
        : invoke('set_keep_awake', { on }),
  };
}

/**
 * A quiet minute of "music" as a WAV blob for the browser variant: a chord with a kick and
 * hi-hat pattern, so playback, equalizer and spectrum have something real to work with.
 */
function sampleWav(seconds = 60, rate = 22050): string {
  const samples = seconds * rate;
  const buffer = new ArrayBuffer(44 + samples);
  const view = new DataView(buffer);
  const text = (offset: number, s: string) =>
    [...s].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  text(36, 'data');
  view.setUint32(40, samples, true);
  const data = new Uint8Array(buffer, 44);
  const chords = [
    [110, 220, 277, 330, 659, 1319],
    [98, 196, 247, 294, 587, 1175],
  ];
  let seed = 1;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < samples; i++) {
    const t = i / rate;
    const chord = chords[Math.floor(t / 2) % chords.length]!;
    let v = 0;
    for (const hz of chord) v += Math.sin(2 * Math.PI * hz * t) / chord.length;
    const beat = t % 0.5;
    const kick =
      Math.sin(2 * Math.PI * (55 + 90 * Math.exp(-beat * 30)) * beat) * Math.exp(-beat * 9);
    const hat = (t + 0.25) % 0.5 < 0.04 ? noise() * 0.5 : 0;
    const swell = 0.6 + 0.4 * Math.sin(t * 1.3);
    v = 0.35 * v * swell + 0.45 * kick + 0.2 * hat;
    data[i] = 128 + Math.round(Math.max(-1, Math.min(1, v)) * 40);
  }
  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
}

export function browserPlatform(search = window.location.search): Platform {
  const nowPlaying = new Set<(e: NowPlayingEvent) => void>();
  // Main window and floating player talk through a BroadcastChannel (two tabs in tests).
  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('sysradio') : null;
  const on = <T>(type: string, handler: (payload: T) => void) => {
    const listener = (e: MessageEvent<{ type: string; payload: T }>) => {
      if (e.data?.type === type) handler(e.data.payload);
    };
    channel?.addEventListener('message', listener);
    return Promise.resolve(() => channel?.removeEventListener('message', listener));
  };
  const post = (type: string, payload: unknown) => channel?.postMessage({ type, payload });
  let sample = '';
  const read = <T>(key: string): T | undefined => {
    try {
      const raw = localStorage.getItem(`sysradio:${key}`);
      return raw ? (JSON.parse(raw) as T) : undefined;
    } catch {
      return undefined;
    }
  };
  const playSample = (session: string) => {
    // Tests may set `sysradio:fake-error` to make every connection fail.
    if (read<boolean>('fake-error')) return 'http://127.0.0.1:1/unreachable.mp3';
    sample ||= sampleWav();
    // Simulate a station sending its first title shortly after connecting.
    setTimeout(() => {
      // Tests may set `sysradio:fake-title` (a JSON string) to try other titles.
      const title = read<string>('fake-title') ?? 'Beispiel-Interpret – Beispieltitel';
      for (const h of nowPlaying) h({ session, title });
    }, 300);
    return sample;
  };
  // Tests may set `sysradio:fake-stations` (a JSON array) to replace the sample directory.
  const directory = () => read<Station[]>('fake-stations') ?? sampleStations;
  const capabilities = simulatedCapabilities(search);
  return {
    kind: 'browser',
    isMac,
    capabilities,
    native: null,
    // A simulated phone or TV takes Esc for its back button (what a remote's Back sends).
    async onBack(handler) {
      if (capabilities.form === 'desktop') return () => {};
      const listener = (e: KeyboardEvent) => {
        if (e.key === 'Escape' && !e.defaultPrevented) handler();
      };
      window.addEventListener('keydown', listener);
      return () => window.removeEventListener('keydown', listener);
    },
    streamUrl: (_url, session) => playSample(session),
    hlsUrl: (url) => url,
    async attachHls(audio) {
      audio.src = playSample('hls');
      return () => {};
    },
    // Only logos bundled with the app (public/sample-logos): no network access in this variant.
    logoUrl: (favicon) => (favicon.startsWith('sample-logos/') ? `/${favicon}` : ''),
    async search(query) {
      const name = query.name.trim().toLowerCase();
      const tag = query.tag.trim().toLowerCase();
      const codes =
        query.countryCodes.length > 0
          ? query.countryCodes
          : query.countryCode
            ? [query.countryCode]
            : [];
      const list = directory()
        .filter((s) => !name || s.name.toLowerCase().includes(name))
        .filter((s) => !tag || s.tags.some((t) => t.includes(tag)))
        .filter((s) => codes.length === 0 || codes.includes(s.countryCode))
        .filter((s) => !query.language || s.language === query.language);
      if (query.order === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
      return list.slice(query.offset, query.offset + query.limit);
    },
    byIds: async (ids) => directory().filter((s) => ids.includes(s.id)),
    countries: async () => sampleFacets.countries,
    languages: async () => sampleFacets.languages,
    async resolveStream(url) {
      if (!/^https?:\/\/[^/]+/i.test(url.trim())) throw 'invalid_url';
      if (url.includes('offline')) throw 'unreachable';
      const host = new URL(url.trim()).hostname;
      const hls = url.includes('.m3u8');
      return {
        url: url.trim(),
        hls,
        name: `Stream ${host}`,
        codec: hls ? '' : 'MP3',
        bitrate: hls ? 0 : 128,
      };
    },
    countClick: () => {},
    audioStarted: () => {},
    load: async (key) => read(key),
    async save(key, value) {
      try {
        localStorage.setItem(`sysradio:${key}`, JSON.stringify(value));
      } catch {
        // Storage may be unavailable (private mode); the session still works.
      }
    },
    async onNowPlaying(handler) {
      nowPlaying.add(handler);
      return () => nowPlaying.delete(handler);
    },
    onTrayAction: async () => () => {},
    updateTray: async () => {},
    setCloseToTray: async () => {},
    setAlwaysOnTop: async () => {},
    showUi: async () => {},
    setMiniMode: async (enabled) => void post('mini-mode', enabled),
    hideWindow: async () => {},
    quit: async () => {},
    showWindow: async () => {},
    setGlobalShortcuts: async () => [],
    getAutostart: async () => false,
    setAutostart: async () => {},
    version: async () => '0.0.0-browser',
    openUrl: async (url) => void window.open(url, '_blank', 'noopener'),
    // Tests simulate an update with localStorage `sysradio:fake-update` = version.
    async checkUpdate() {
      if (capabilities.updates === 'none') return null;
      const version = localStorage.getItem('sysradio:fake-update');
      return version ? { version, notes: 'Sample notes' } : null;
    },
    async installUpdate(onProgress) {
      for (const step of [0.25, 0.5, 0.75, 1]) {
        await new Promise((resolve) => setTimeout(resolve, 150));
        onProgress(step);
      }
    },
    sendSnapshot: (snapshot) => post('snapshot', snapshot),
    sendSpectrum: (levels) => post('spectrum', levels),
    onCommand: (handler) => on('command', handler),
    onSnapshot: (handler) => on('snapshot', handler),
    onSpectrum: (handler) => on('spectrum', handler),
    sendCommand: (command) => post('command', command),
    // The Fullscreen API refuses without a user gesture; the stage then simply stays windowed.
    async setFullscreen(on) {
      try {
        if (on) await document.documentElement.requestFullscreen();
        else if (document.fullscreenElement) await document.exitFullscreen();
      } catch {
        // Refused or unsupported.
      }
    },
    isFullscreen: async () => document.fullscreenElement != null,
    async onFullscreenChange(handler) {
      const listener = () => handler(document.fullscreenElement != null);
      document.addEventListener('fullscreenchange', listener);
      return () => document.removeEventListener('fullscreenchange', listener);
    },
    keepAwake: async () => {},
  };
}

export function createPlatform(): Promise<Platform> {
  return '__TAURI_INTERNALS__' in window ? tauriPlatform() : Promise.resolve(browserPlatform());
}
