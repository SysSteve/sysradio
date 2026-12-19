# Architecture

SysRadio is a [Tauri 2](https://tauri.app) app: a Svelte 5 interface in the system web view
(WebView2 on Windows, WebKit on macOS and iOS, WebKitGTK on Linux, Android System WebView on
Android) and a Rust shell. On the desktop, playback happens in the web view; on Android and iOS
a native player plays the same proxy address (see [Mobile playback](#mobile-playback)). The
Rust side provides a local stream proxy, the station directory client and, on the desktop,
tray, windows and autostart.

```
┌──────────────────────── SysRadio (Tauri) ─────────────────────────┐
│  Web view (Svelte)                        Rust                    │
│  ┌──────────────┐  commands/events  ┌───────────────────────────┐ │
│  │ App, player  │ ────────────────▶ │ lib.rs: tray, windows,    │ │
│  │ <audio>      │ ◀──────────────── │ autostart, commands       │ │
│  └──────┬───────┘  "now-playing"    ├───────────────────────────┤ │
│         │ http://127.0.0.1:port     │ streamproxy::proxy        │──┼──▶ stations
│         └──────────────────────────▶│  ICY titles, HLS, CORS    │ │
│                                     ├───────────────────────────┤ │
│                                     │ streamproxy::directory    │──┼──▶ radio-browser.info
│                                     └───────────────────────────┘ │
└───────────────────────────────────────────────────────────────────┘
```

## Repository layout

| Path                            | Contents                                                                                                                                                                                                                                                  |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/`                          | Interface: `App.svelte` (main window), `MiniApp.svelte` (floating player), `components/`, `lib/`                                                                                                                                                          |
| `src/lib/`                      | State (`app.svelte.ts`), player (`player.svelte.ts`), Web Audio chain (`audio-graph.ts`), equalizer (`eq.ts`), shortcuts (`keybindings.ts`), favorites (`library.ts`), regions and genres (`catalog.ts`), platform layer (`platform.ts`), texts (`i18n/`) |
| `src/lib/` (mobile)             | Mirror of the native player (`native-player.svelte.ts`, `native-media*.ts`, `native-effects.ts`), TV remote navigation (`spatial-nav.ts`), Android back button (`back.ts`), WebView version check (`webview.ts`)                                          |
| `src-tauri/src/`                | Rust shell: `lib.rs` (shared core: proxy, commands), `shell/desktop.rs` (windows, tray, shortcuts, updater), `shell/mobile.rs` (Android, iOS), `linux.rs` (mixer name, MPRIS), `mixer.rs` (Windows volume mixer name)                                     |
| `src-tauri/gen/`                | Generated Android (`android/`) and Xcode (`apple/`) projects, kept in the repository with our changes (manifest, backup rules, network security config, background audio)                                                                                 |
| `plugins/media/`                | Native player for Android (Kotlin, Media3) and iOS (Swift, AVPlayer) as a local Tauri plugin; [its README](../plugins/media/README.md) has the contract                                                                                                   |
| `src-tauri/crates/streamproxy/` | Stream proxy, ICY parser, HLS rewriting, directory client, stream URL checks; testable without Tauri                                                                                                                                                      |
| `e2e/`                          | Playwright and axe tests, screenshots; `fixtures/tone.mp3` for the test stream                                                                                                                                                                            |
| `scripts/`                      | Build, release and check scripts, among them the platform smoke tests and `test-stream.mjs`                                                                                                                                                               |
| `brand/`                        | Design tokens (`tokens.json`) and the app icon                                                                                                                                                                                                            |

## Playback

1. `Player.play(station)` starts a new session and points the `<audio>` element at
   `http://127.0.0.1:<port>/stream?t=<token>&s=<session>&u=<station URL>`.
2. The proxy requests the stream with `Icy-MetaData: 1`. If the station sends `icy-metaint`,
   `IcyDemuxer` separates audio from metadata; audio goes to the web view, each new
   `StreamTitle` becomes a `now-playing` event `{session, title}`.
3. The player only accepts titles of the current session.
4. If a stream drops, the player reconnects after 1, 2, 4, 8 and 15 seconds, then shows an
   error with "Try again". The proxy ends streams that send no data for 20 seconds.
5. HLS stations use hls.js; the proxy rewrites playlists (`/hls`) so that segments (`/seg`)
   also come through it.

The `<audio>` element runs in CORS mode, so the Web Audio chain (pre-gain → 10 biquad filters →
analyser) can process it for the equalizer and the spectrum. The proxy sends CORS headers only
for the app's own origins.

## Mobile playback

Audio from the web view does not survive the background on phones: iOS mutes Web Audio when the
app leaves the screen, and the Android web view is paused with its activity. So on Android and
iOS the native side plays:

- The web view sends the station to the `media` plugin; the native player (Media3 on Android,
  AVPlayer on iOS) plays the same `127.0.0.1` proxy address as the desktop `<audio>` element.
  Song titles go from the Rust proxy straight to the native side, not through JavaScript.
- The native side runs without the web view: reconnects (1, 2, 4, 8, 15 seconds), next and
  previous station (favorites as the queue), the sleep timer, notification, lock screen and
  Bluetooth or remote control keys. JavaScript timers are not reliable in the background.
- The interface mirrors the native state (`state` event), much as the floating player mirrors
  the main window.
- Android has equalizer and spectrum as a Media3 audio processor (ten biquads with the formulas
  of the Web Audio specification, and an FFT that matches the `AnalyserNode`). iOS has neither
  yet; the interface hides them.
- "Stop means disconnect": pause, unplugged headphones, lost audio focus and the sleep timer all
  close the stream, and playing always starts live.

On iOS the system may take back the proxy's listening socket while the app is suspended; the
proxy is checked and, if needed, restarted when the app comes back to the front.

## Platform layer

`src/lib/platform.ts` contains everything the interface needs from the shell.
`tauriPlatform()` calls the Rust commands and plugins; `browserPlatform()` runs the same
interface in a plain browser for `pnpm dev`, the Playwright tests and screenshots (sample
stations, a generated sample tune, `localStorage`, `BroadcastChannel` between windows).

`Capabilities` says what the current system offers (tray, floating player, autostart,
system-wide shortcuts, equalizer, spectrum, how updates work, who owns the media controls),
derived from the operating system, the bundle type, Wayland and whether the device is a TV. The
interface shows only what is there instead of asking for the platform. In the browser,
`?simulate=phone|tv|wayland|notify` switches to the other sets.

## Player colors and stage

The player takes its colors from the station's logo. `logo-color.ts` picks a hue from the
logo's pixels, `sleeve.ts` turns that hue into a light, a dark and a stage palette, and
`sleeve-state.svelte.ts` applies them as CSS variables; without a usable logo the neutral
tokens from `brand/tokens.json` apply. The palettes are derived by formula, and
`sleeve.test.ts` checks their contrast for every hue.

The stage (`StageView.svelte`) is a full-screen dialog with a clock and a mirrored wave drawn
on a canvas. `AppState.openStage()` and `closeStage()` own the full screen and the request to
keep the display on; the view never touches either. `wantsWake()` in `stage.ts` keeps the
display on only while the stage is open in full screen, a station plays and the window is
visible. The request goes to `awake.rs` on the desktop (Windows `SetThreadExecutionState`, a
macOS IOKit power assertion, nothing on Linux) and to the media plugin on Android
(`FLAG_KEEP_SCREEN_ON`) and iOS (`isIdleTimerDisabled`). On TV the stage also opens after five
minutes without input (`ambient.ts`). The TV stage handles remote controls before the usual
dismissal logic. `StageShelf.svelte` browses the same favorites as the main player and only
tunes in on confirmation. The shelf pauses the canvas loop while it covers the visualization.
All three views share the same spectrum, with a quiet fallback when samples are unavailable.

## Windows

- `main`: the player; it also plays the audio.
- `mini` (`mini.html`): the floating player. A borderless, always-on-top, freely resizable
  window that mirrors the main window (`player-snapshot`, `player-spectrum` events) and sends
  commands back (`player-command`).
- Both start hidden. The interface calls `show_ui` when it is ready; with `--minimized`
  (autostart) SysRadio stays in the tray.

## Storage

Tauri store `sysradio.json` in the app data folder:

- `settings`: volume, language, window options, equalizer, shortcuts, update preference
- `library`: favorites (in display order) and history (up to 25)
- `songHistory`: the last 100 titles with station name, directory ID, logo address and time
- `likedSongs`: songs kept with the heart, independent of the history

Stored data is validated on load (`restoreSettings`, `restoreLibrary`, `restoreSongs`). On Android this file,
and only this file, is part of Android's Auto Backup and device transfer (backup rules in
`src-tauri/gen/android/app/src/main/res/xml/`). It survives an app update only if the new APK
carries the same signature.

## Updates

The Tauri updater checks
`https://github.com/SysSteve/sysradio/releases/latest/download/latest.json`. Update packages
are signed in CI; the app only installs updates signed with the project key (public key in
`src-tauri/tauri.conf.json`). The Windows installer (`src-tauri/windows/installer.nsi`, based
on Tauri's template) updates in place without uninstalling. On Linux the AppImage takes the
same path.

Where the app cannot install anything itself (deb and rpm, which belong to the package
manager, and Android and iOS), the `latest_release` command reads the same `latest.json` and
the interface only shows a notice with a link to the release page. Installing a package with
administrator rights or asking Android for permission to install apps was left out on purpose.

## Security

- The stream proxy listens on `127.0.0.1` only and requires a random per-run token, compared in
  constant time. On phones every app on the device can reach `127.0.0.1`, so the token is the
  only protection there. The proxy fetches only `http(s)` URLs; logos only as raster images up
  to 1 MB.
- Android allows clear text only to `127.0.0.1` (network security config); iOS allows local
  networking without opening App Transport Security further. Release builds are not debuggable.
- The Xcode project never contains a team ID and the Android signing key is not in the
  repository; a unit test and `.gitignore` guard that.
- Content security policy in `tauri.conf.json`; Tauri permissions in `src-tauri/capabilities/`:
  `default.json` and `mobile.json`/`desktop.json` for all windows, `song-search.json` (opener links
  to the three search sites) and `desktop-main.json` (fullscreen) only for the main window.
- TLS through rustls with the operating system's certificate store.

## Checks

| Command                                             | What it does                                                               |
| --------------------------------------------------- | -------------------------------------------------------------------------- |
| `pnpm check`                                        | Prettier, svelte-check, Vitest, Rust tests of the proxy crate              |
| `pnpm check:rust`                                   | The whole Rust app in Docker: rustfmt, clippy (warnings are errors), tests |
| `pnpm test:e2e:docker`                              | Playwright and axe in the official Playwright Docker image                 |
| `pnpm screens`                                      | Screenshots of all views                                                   |
| `cargo run -p streamproxy --example live -- "name"` | Live check against real stations (in `src-tauri/`)                         |
| `pnpm smoke:linux`                                  | The real app in Docker with a virtual screen, D-Bus and a PulseAudio sink  |
| `sh scripts/linux-packages.sh`                      | AppImage, deb and rpm, each installed and smoke-tested on several distros  |
| `pnpm check:rust:android`                           | clippy for the Android target                                              |
| `sh scripts/android.sh build\|install\|smoke\|tv`   | Android debug build, emulator or device smoke test, TV remote flow         |
| `sh scripts/ios-sim.sh`                             | iOS simulator: start, play the test stream, keep playing in the background |
| `node scripts/test-stream.mjs`                      | Local test stream with ICY titles and a byte counter, used by the smokes   |
