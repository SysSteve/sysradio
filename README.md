<p align="center">
  <img src="docs/screenshots/banner.png" alt="SysRadio: internet radio for your desktop. Beautiful, fast, private. The main window in the colors of the station's logo and the floating player with the animated spectrum.">
</p>

<p align="center">
  <a href="https://github.com/SysSteve/sysradio/releases/latest"><img src="https://img.shields.io/github/v/release/SysSteve/sysradio?label=download&color=4a36cc" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20Android-1b1060" alt="Windows, macOS, Linux and Android">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-4a36cc" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/WCAG-2.2%20AA-0f7a3d" alt="Accessible: WCAG 2.2 AA">
</p>

# SysRadio

**Internet radio for your desktop, phone and TV. Beautiful, fast, private.**

Tens of thousands of stations from the free, community-run
[radio-browser.info](https://www.radio-browser.info) directory, in a player that stays out of
your way: it lives in the tray, answers to your media keys, shows what is playing right now and
shapes the sound to your taste. On Android it keeps playing with the screen off and listens to
the lock screen, Bluetooth headphones and the TV remote. No account, no ads, no tracking.

**[Download for Windows, macOS, Linux and Android →](https://sysradio.org/#download)**
On iPhone, you can [build it yourself](#iphone-build-it-yourself). More on
[sysradio.org](https://sysradio.org).

## A closer look

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/favorites-dark.png" alt="The main window playing a station: a large station logo, the song title and labeled buttons on a dark red background taken from the logo; below, the list of favorites.">
      <h3>Your stations, one click away</h3>
      Live song titles straight from the stream, a player in the colors of the station's logo
      and favorites you simply drag into order.
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/search-dark.png" alt="Search with quick genre buttons and filters for country or region, language, genre and sort order; Latin America is selected.">
      <h3>Find anything on air</h3>
      Search tens of thousands of stations by name, country, whole regions like Latin America,
      language and genre, and sort by popularity, rating, trend or sound quality. Missing a
      station? Add it by its stream URL.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/equalizer-dark.png" alt="The 10-band equalizer with vertical sliders from 32 Hz to 16 kHz and the Rock preset selected.">
      <h3>Shape your sound</h3>
      A 10-band equalizer with 12 presets, from Bass boost to Voice, plus your own presets for
      headphones, car or living room.
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/shortcuts-dark.png" alt="The keyboard shortcut editor: every action has a shortcut inside the app and an optional system-wide one.">
      <h3>Keyboard first</h3>
      Every shortcut is yours to choose, inside the app and system-wide, so you can skip to
      the next station from any program. Media keys just work.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/favorites-light.png" alt="The main window in light mode.">
      <h3>Light or dark</h3>
      Follows your system theme, with high contrast in both. Built and tested for WCAG 2.2 AA:
      fully usable with keyboard and screen reader.
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/floating-player.png" alt="The floating player: a small window with station logo, title, controls and the spectrum.">
      <h3>The floating player</h3>
      Shrink SysRadio to a tiny always-on-top window and resize it freely: from just a play
      button to a full mini player with volume and spectrum.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/stage-dark.png" alt="The stage: on a dark background, the station logo, the song title, a round clock of dots showing 21:41 and a wide mirrored wave.">
      <h3>The stage</h3>
      One click fills the screen with a large clock, the song title and a wave that moves with
      the music. While a station plays there, the display stays on.
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/song-history-dark.png" alt="Song history: titles grouped under Today, each with the station, the time, a search button and a heart.">
      <h3>Never lose a song</h3>
      Song history keeps the last 100 titles your stations played. Play the station again,
      keep a song with the heart or look it up on Spotify, Apple Music or YouTube.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/tv-dark.png" alt="SysRadio on a TV: a wide band with the station logo, the song title and labeled buttons; below, the favorites as a row of large station covers.">
      <h3>Made for the TV</h3>
      On Fire TV and Android TV, a wide player with labeled buttons and your favorites as a
      shelf of covers, all with the remote.
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/phone-dark.png" alt="SysRadio on a phone: the player on top with the station logo, the title and a row of round buttons; below, the list of favorites.">
      <h3>In your pocket</h3>
      On Android the music keeps playing with the screen off, with controls on the lock
      screen and on Bluetooth headphones.
    </td>
  </tr>
</table>

## Everything at a glance

- **Find stations:** search by name, country or region (for example Latin America), language
  and genre; sort by popularity, rating, trend or sound quality.
- **Your own stations:** add any stream by URL, including `.pls`, `.m3u` and HLS (`.m3u8`)
  playlists.
- **Favorites and history:** reorder favorites with drag and drop or the keyboard.
- **Song history** shows the last 100 titles reported by your stations, grouped by day with the
  station and time; play a song's station again straight from the list. Tap the heart to keep
  a song in **Liked songs** even after you clear the history. You can search for a title on
  Spotify, Apple Music or YouTube from either list (not on TV).
- **Stage:** a full-screen view with a large clock, the song title and a wave that moves with
  the music. While it fills the screen and a station plays, the display stays on.
  On Fire TV and Android TV, press **Down** to browse favorites, **Left/Right** to move
  and **OK** to play. **Up** or **Back** closes the shelf without changing stations.
  With the shelf closed and the visualizer on, **Left/Right** cycles through Wave, Ribbon and Pulse.
- **Now playing:** song titles from the stream, in the window, the tray tooltip and the system
  media overlay.
- **Equalizer:** 10 bands, 12 presets and your own.
- **Animated spectrum** on the stage and in the floating player.
- **Sleep timer:** stops playback after 15 to 180 minutes.
- **Floating player** (desktop): a small, freely resizable window that stays on top.
- **Keyboard first** (desktop): every shortcut can be changed, inside the app and system-wide;
  media keys always work.
- **Tray and autostart** (desktop): start at sign-in, close to the tray.
- **Background playback** (Android, iPhone): keeps playing with the screen off, controls in the
  notification, on the lock screen and on Bluetooth devices.
- **TV:** on Fire TV and Android TV, a large layout you operate with the remote, with your
  favorites as a shelf of station covers.
- **Accessible:** built and tested for WCAG 2.2 AA (screen readers, keyboard, contrast).
- **Languages:** English, German, Spanish, French, Korean and Turkish.
- **Private:** SysRadio collects no data. Favorites and settings stay on your device; see
  [PRIVACY.md](PRIVACY.md) for the services it connects to.

## Platforms

The same app runs everywhere, but not every feature exists on every system:

|                                | Windows, macOS          | Linux                                               | Android (phone, TV)                       | iPhone (self-built)              |
| ------------------------------ | ----------------------- | --------------------------------------------------- | ----------------------------------------- | -------------------------------- |
| **Tray**                       | yes                     | yes; on GNOME only with the AppIndicator extension  | no; controls in the notification          | no                               |
| **Floating player**            | yes                     | yes                                                 | no                                        | no                               |
| **System-wide shortcuts**      | yes                     | on X11; not on Wayland (see below)                  | no; media keys and the TV remote work     | no                               |
| **Equalizer and spectrum**     | yes                     | yes                                                 | yes                                       | no                               |
| **Background and lock screen** | plays on when minimized | plays on when minimized                             | yes: notification, lock screen, Bluetooth | yes: lock screen, Control Center |
| **Stage keeps the display on** | yes                     | no                                                  | yes                                       | yes                              |
| **Updates**                    | install themselves      | AppImage installs itself; deb and rpm show a notice | notice in the app; install the new APK    | rebuild and reinstall            |

See [Known limitations](#known-limitations) for the details per system.

## System requirements

|                 | Windows                                                                                                       | macOS                                  | Linux                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------- |
| **Version**     | Windows 10 or 11, 64-bit                                                                                      | macOS 11 Big Sur or later              | glibc 2.35 or newer, for example Ubuntu 22.04, Debian 12, Fedora                       |
| **Processor**   | x64 (on Windows 11 on Arm via the built-in x64 emulation)                                                     | Apple silicon or Intel (universal app) | x86_64 or aarch64                                                                      |
| **Web runtime** | Microsoft Edge WebView2: built into Windows 11 and current Windows 10; the installer adds it if it is missing | built in (WebKit)                      | WebKitGTK and GStreamer: deb and rpm pull them in, the AppImage brings its own         |
| **Disk space**  | under 10 MB                                                                                                   | about 15 MB                            | deb and rpm about 4 MB plus their dependencies; the AppImage well over 70 MB           |
| **Rights**      | no administrator rights needed (installs for your user)                                                       | drag into Applications                 | deb and rpm install through your package manager; the AppImage runs without installing |

**Android:** Android 9 or later on a phone, Fire TV (Fire OS 7 or later) or Android TV with an
ARM processor (64-bit or 32-bit), and Android System WebView 105 or later. SysRadio tells you
if the WebView is too old. Fire TV devices with Vega OS (some newer sticks) cannot run Android
apps, so SysRadio does not run there.

**iPhone:** iOS 16 or later, a Mac with Xcode and a free Apple ID (see
[below](#iphone-build-it-yourself)).

You also need an **internet connection** and a sound output. A station uses about as much data
as its bitrate: 128 kbit/s is roughly 60 MB per hour, high-quality 320 kbit/s streams about
145 MB per hour.

## Install

Download the latest version from [sysradio.org](https://sysradio.org/#download) or from
[Releases](https://github.com/SysSteve/sysradio/releases/latest).

### Windows and macOS

- **Windows:** `SysRadio_x.y.z_x64-setup.exe`. Running a newer installer updates SysRadio in
  place; favorites and settings stay.
- **macOS:** `SysRadio_x.y.z_universal.dmg`, then drag SysRadio into Applications.

The installers are not code-signed yet. Windows may show "Windows protected your PC": choose
**More info → Run anyway**. With Smart App Control turned on, Windows 11 blocks unsigned apps
completely until code signing is in place. Free code signing by the SignPath
Foundation is planned; see the [code signing policy](CODE_SIGNING.md).

On macOS, the first start shows "Apple could not verify SysRadio is free of malware", because the
app is not notarized yet. Click **Done**, open **System Settings → Privacy & Security**, scroll
down and click **Open Anyway**, then confirm with **Open** (macOS may ask for your password).
After that SysRadio opens normally. Code signing and notarization are planned.

### Linux

Pick one of three formats. The examples show x86_64; for aarch64 the files end in
`_aarch64.AppImage`, `_arm64.deb` and `.aarch64.rpm`.

- **AppImage** (any distribution): `SysRadio_x.y.z_amd64.AppImage`. Make it executable
  (`chmod +x`) and start it. It brings its own web view and GStreamer, including the codecs
  for AAC stations, and updates itself like the Windows and macOS versions. It needs FUSE 2,
  which many current distributions no longer install by default (on Ubuntu the package
  `libfuse2`, on 24.04 and later `libfuse2t64`). Without FUSE, start it with
  `--appimage-extract-and-run`.
- **deb** (Debian, Ubuntu and derivatives): `sudo apt install ./SysRadio_x.y.z_amd64.deb`.
- **rpm** (Fedora and similar): `sudo dnf install ./SysRadio-x.y.z-1.x86_64.rpm`.

The deb and rpm packages pull in the GStreamer plugins SysRadio needs (good, bad and libav).
They do not update themselves: SysRadio shows a notice when a new version is out, and you
install the new package the same way. Favorites and settings stay.

### Android, Fire TV and Android TV

One APK for phones and TVs, from the same release page. On Fire TV you can also get SysRadio
from the Amazon Appstore (see below); it is not in the Google Play Store.

- **Phone:** download the `.apk` on the phone and open it. Android asks once whether your
  browser or file manager may install unknown apps; allow it.
- **Fire TV and Android TV:** install the APK with a downloader app from your TV's app store,
  or from a computer with `adb install`. The TV also asks to allow installing unknown apps
  for that app.
- **Find it on Fire TV:** Fire TV does not put apps from outside the Amazon Appstore on the
  home screen by itself. Hold the **Home** button for about two seconds and choose **Apps**
  (on older Fire TV software: **Apps**, then **See all**); SysRadio is near the end of the
  list. Some Fire TV versions show such apps with an empty or gray tile. To keep it in front,
  highlight it, press the menu button (☰) and pin or move it to the front (the wording depends
  on the Fire TV software version).

When a new version is out, SysRadio shows a notice; **View** opens the release page. Install
the new APK over the old one, without uninstalling first: favorites and settings stay. An
update only works with APKs from this project's releases, since Android accepts an update only
with the same signature. Uninstalling removes your favorites unless Android restores them from
its backup (see [PRIVACY.md](PRIVACY.md)).

**Fire TV from the Amazon Appstore:** search for SysRadio on your Fire TV or open the
[store page](https://www.amazon.com/dp/B0HWKDCZ9X). Updates then come through the Appstore. The Appstore version and
the APK from the release page cannot update each other, since Amazon signs its version with
its own key: to switch, uninstall the other one first, which removes your favorites unless
Android restores them from its backup.

### iPhone: build it yourself

There is no App Store version. With a free Apple ID you can build SysRadio on a Mac and put it
on your own iPhone. Apple limits such apps: they stop starting after 7 days, and then you
install them again (favorites stay). A free Apple ID can have at most 3 such apps on a device
at the same time.

1. Install Xcode, [Node.js](https://nodejs.org) 22, [pnpm](https://pnpm.io),
   [Rust](https://rustup.rs) and the
   [Tauri prerequisites for iOS](https://v2.tauri.app/start/prerequisites/#ios), then run
   `pnpm install` in this repository.
2. In Xcode, add your Apple ID under **Xcode → Settings → Accounts**.
3. Connect the iPhone with a cable, confirm **Trust** on the iPhone, and turn on
   **Settings → Privacy & Security → Developer Mode** (the iPhone restarts).
4. Write your team ID and the iPhone's device ID into a file outside the repository:

   ```sh
   SYSRADIO_TEAM_ID=AB12CD34EF   # your 10-character team ID
   SYSRADIO_DEVICE_UDID=...      # Xcode → Window → Devices and Simulators → Identifier
   ```

   To find your team ID, open `src-tauri/gen/apple/sysradio.xcodeproj` in Xcode, choose your
   team under **Signing & Capabilities** of the `sysradio_iOS` target and read the
   `DEVELOPMENT_TEAM` line that `git diff` then shows. Undo that change afterwards with
   `git checkout src-tauri/gen/apple`: the build gets the team ID from the file on the command
   line only, so that no personal team ID ends up in the repository (a test checks that).

5. Build, install and start SysRadio:

   ```sh
   SYSRADIO_IOS_ENV=/path/to/that/file sh scripts/ios-device.sh
   ```

6. The first start fails until you trust yourself as the developer: on the iPhone, open
   **Settings → General → VPN & Device Management**, choose your Apple ID and trust it.

After 7 days, run step 5 again. The script never uninstalls the app, so your favorites survive.

### Verify a download

To check that a download was built from this repository, verify its build provenance with the
[GitHub CLI](https://cli.github.com): `gh attestation verify <file> --repo SysSteve/sysradio`
(details in [CODE_SIGNING.md](CODE_SIGNING.md)). This works for the Windows and macOS
installers, the Linux packages and the Android APK.

## Known limitations

**Linux**

- **Tray:** GNOME shows the tray icon only with the AppIndicator extension. That is why "Close
  button minimizes to the notification area" is off by default on Linux. If the icon is
  missing, start SysRadio again to bring the window back. A click on the icon opens its menu.
- **Wayland:** SysRadio cannot register system-wide shortcuts there. The shortcuts inside
  SysRadio and the media keys work; for system-wide ones, add a shortcut in your desktop's
  settings, for example one that runs `playerctl play-pause`. Wayland also does not let SysRadio restore the
  window position, and GNOME ignores "Keep window on top".
- **Media keys and the desktop's media controls (MPRIS):** with the deb or rpm package on a
  current distribution (WebKitGTK 2.52 or later), SysRadio appears as its own player
  "SysRadio" with station and song title. The AppImage and older systems use the web view's
  built-in player: play and pause work, but no title is shown.
- **NVIDIA graphics:** if the window stays empty or flickers, start SysRadio with
  `WEBKIT_DISABLE_DMABUF_RENDERER=1`.
- **AppImage:** needs FUSE 2 (see [Install](#linux)) and is much larger than the packages. It
  includes GStreamer's `gst-libav` plugin and the FFmpeg libraries of Ubuntu 22.04 so that AAC
  stations play. Those libraries are built with `--enable-gpl` and are licensed under
  GPL-2.0-or-later; they are separate programs that SysRadio only ships alongside, and
  SysRadio itself stays under the MIT License. The GPL text and a list of the bundled
  libraries are in the AppImage under `usr/share/doc/sysradio/`; the release notes link the
  sources.

**Android, Fire TV and Android TV**

- No floating player, tray, autostart or keyboard shortcut editor; the controls live in the
  notification and on the lock screen.
- Swiping SysRadio away in the app overview stops playback.
- No automatic installation of updates: SysRadio only shows a notice.
- Fire TV devices with Vega OS cannot run Android apps.
- Not in the Google Play Store; in the [Amazon Appstore](https://www.amazon.com/dp/B0HWKDCZ9X) for Fire TV only.

**iPhone**

- Only as a self-built app; it has to be reinstalled every 7 days.
- No equalizer and no spectrum.
- No floating player, tray, autostart or keyboard shortcut editor.

## Code signing policy

Free code signing provided by [SignPath.io](https://signpath.io), certificate by
[SignPath Foundation](https://signpath.org) (planned). What is signed, who approves
it and how to verify a download: [CODE_SIGNING.md](CODE_SIGNING.md).

## Build from source

You need [Node.js](https://nodejs.org) 22, [pnpm](https://pnpm.io) and
[Rust](https://rustup.rs), plus the
[Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your system.

```bash
pnpm install
pnpm dev            # the UI in a browser, with sample stations
pnpm tauri dev      # the desktop app
pnpm tauri build    # installers and packages in src-tauri/target/release/bundle
pnpm check          # format, types, unit tests
```

On Linux, playback also needs the GStreamer plugins at runtime: `gstreamer1.0-plugins-good`,
`gstreamer1.0-plugins-bad` and `gstreamer1.0-libav` on Debian and Ubuntu,
`gstreamer1-plugins-good`, `gstreamer1-plugins-bad-free` and `gstreamer1-plugin-libav` on
Fedora.

For Android and iOS, add the
[mobile prerequisites](https://v2.tauri.app/start/prerequisites/#configure-for-mobile-targets).
`pnpm tauri android build` and `pnpm tauri ios build` build the apps; the scripts for checks on
emulators, simulators and devices are listed in [CONTRIBUTING.md](CONTRIBUTING.md).

How it is built: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## How it works

SysRadio is built with [Tauri 2](https://tauri.app) (Rust) and [Svelte 5](https://svelte.dev).
A small proxy inside the app, bound to `127.0.0.1` and protected by a random token, fetches
the streams. It reads the song titles (ICY metadata), makes plain `http` streams and HLS
playable, and lets the equalizer process the audio. On the desktop the web view plays the
audio; on Android and iPhone a native player does, so that playback carries on in the
background and from the lock screen.

## Contributing

Bug reports, ideas and pull requests are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md).
Security issues: please follow [SECURITY.md](SECURITY.md).

## Credits and license

Station data: [radio-browser.info](https://www.radio-browser.info), a free community project.
Streams come directly from the stations; SysRadio does not host or record anything.

SysRadio is released under the [MIT License](LICENSE). The licenses of the libraries it
includes are shown in the app under Settings → About → Third-party licenses.
