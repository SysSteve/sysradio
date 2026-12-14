# Changelog

All notable changes to SysRadio. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versions follow
[Semantic Versioning](https://semver.org/).

## [1.3.0] - 2026-12-14

### Added

- **Stage:** a full-screen view with a large studio clock, the song title and a mirrored wave
  that moves with the music. Open it with **Stage** in the player on any device; any key,
  click or Back closes it. On TV it opens by itself after five minutes without a key press
  while a station plays, and replaces the dark idle screen. While the stage fills the screen
  and a station plays, the display stays on (Windows, macOS, Android, iPhone; not on Linux).
- **Song history and liked songs** (thanks to [@mrt-l](https://github.com/mrt-l), #9): the
  last 100 titles reported by your stations, grouped by day with the station and time. Play a
  song's station again from its row, keep songs in **Liked songs** with the heart and search
  for a title on Spotify, Apple Music or YouTube (not on TV). You can turn off song history in
  Settings.

### Changed

- **New look:** the player takes on the color of the station's logo and shows a large cover,
  the song title and labeled buttons.
  - Desktop: the player is a column on the left, your lists are on the right. The window now
    opens at 1100 × 700.
  - Phones: a compact player on top, the lists below.
  - TV: a wide band with cover, title, "playing since" and labeled buttons; your favorites
    sit below as a shelf of covers that you move through with the remote. To move or remove
    a station, press the menu button (☰) or hold OK on its cover.
- The spectrum now lives on the stage and in the floating player instead of the main player.
- Station logos that were saved more than 30 days ago are downloaded again, so a station's
  new logo shows up. A logo that several lists need at the same time is downloaded only once.

### Fixed

- A station logo that fails to load shows the radio icon right away instead of a broken
  image.

## [1.2.0] - 2026-12-13

### Added

- Station logos are kept on your device (up to 20 MB), so lists show them right away after a
  restart and SysRadio downloads fewer of them.
- TV: a power button after Settings quits SysRadio and stops the music. Back still leaves the
  radio playing in the background.

### Changed

- SysRadio downloads at most four station logos at a time and gives a logo that fails to load
  one more try a few seconds later.
- Android: station logos are loaded over HTTPS with the full certificate check against the
  system's certificates, but without downloading certificate revocation lists. Logos are only
  shown as pictures; streams, the station directory and the update check still check
  revocation.

### Fixed

- Fire TV: SysRadio no longer freezes or crashes when a list shows many stations, such as all
  countries at once. Checking the certificates of many logo servers at the same time used up
  the memory Android gives the app.
- TV: the focus ring is no longer cut off at the edges of a list, and the filter fields have
  enough room that a focused field does not touch its neighbours.

## [1.1.2] - 2026-12-13

### Changed

- Phones, tablets and TVs: the volume slider and mute button are gone. The device's volume keys
  or the TV remote set the volume, and SysRadio always plays at full volume there.
- TV: the play controls sit in the middle of the player, station name and title are centered,
  and the layout uses more of the screen.
- TV: after five minutes without a key press while a station plays, SysRadio shows a calm, dark
  screen with station and song title that moves a little every minute. Any key brings the app
  back without triggering anything.
- Sleep timer: 15, 30, 60, 90, 120 or 180 minutes.
- TV: no Christmas mode. Its winter landscape was too heavy for TV sticks; the spectrum shows
  instead.

### Fixed

- Fire TV and Android TV: the radio no longer stops after about 20 minutes. The device went to
  sleep and turned off HDMI, and with it the sound; now the display stays on while a station
  plays and the TV sleeps as usual once you stop.
- Fire TV can show SysRadio's notification icon.
- The sleep timer's panel no longer runs off the bottom of short screens such as a TV.
- The README explains where to find SysRadio on Fire TV and how to put it on the home screen.

## [1.1.0] - 2026-12-11

### Added

- Turkish, contributed by @mrt-l. SysRadio picks it up from the system language, or you choose
  Türkçe in Settings. The two messages shown when SysRadio cannot start are translated now too.

### Changed

- Updated the `cookie` library to 0.18.3. SysRadio does not use the part of it that the
  security advisory is about.

## [1.0.0] - 2026-12-10

### Added

- Linux: SysRadio comes as an AppImage, a deb and an rpm package, each for x86_64 and aarch64.
  The AppImage brings its own GStreamer, including the codecs for AAC stations, and updates
  itself. The deb and rpm packages pull in the GStreamer plugins and show a notice when a new
  version is out; you update them through your package manager.
- Linux: the volume mixer lists SysRadio by name. Media keys and the desktop's media controls
  work through MPRIS; with WebKitGTK 2.52 or later (the deb and rpm packages on current
  distributions) SysRadio appears there as its own player with station and song title.
- Android: one APK for phones, Fire TV and Android TV (ARM, 64-bit and 32-bit). SysRadio keeps
  playing with the screen off and in the background, with controls in the notification, on the
  lock screen and on Bluetooth devices. Dropped streams reconnect, and the sleep timer runs on,
  even while the app is in the background. Equalizer and spectrum work as on the desktop.
- Fire TV and Android TV: a large layout for the TV that you operate with the remote. The
  remote's media keys play, stop and switch stations. If the device's WebView is older than
  version 105, SysRadio says so and explains how to update it.
- iPhone: SysRadio can be built with Xcode and a free Apple ID and installed on your own iPhone
  (no App Store version). It plays in the background and shows up on the lock screen and in
  Control Center. There is no equalizer or spectrum on the iPhone yet. The README has the steps.
- The releases include the Linux packages and the Android APK, each with a signed build
  provenance attestation (`gh attestation verify <file> --repo SysSteve/sysradio`).

### Changed

- The settings show only what the system offers. Phones and TVs have no floating player, tray,
  autostart or shortcut editor. On Linux, "Close button minimizes to the notification area" is
  off by default and explains that GNOME needs the AppIndicator extension for the icon. On
  Wayland, the shortcut editor explains that system-wide shortcuts are set up in the desktop's
  settings.
- Where SysRadio cannot install an update itself (deb, rpm, Android), the update bar says that
  a new version is out, and **View** opens its release page.
- SysRadio is built on Tauri 2.13 with current versions of its plugins. The Windows installer
  follows the new Tauri template and still updates in place.

### Security

- The local stream proxy checks its access token in constant time, so response times reveal
  nothing about the token. This matters most on phones, where other apps on the device can
  reach the proxy's local address too.
- Android: the station logo reaches the media controls as a picture, no longer as an address
  that contains the proxy's access token.
- The proxy is only treated as alive when it answers its own health check, not when any program
  accepts connections on its port.
- Android backup now really includes favorites and settings (the backup rules named the wrong
  folder).
- The AppImage ships the GPL text for its bundled FFmpeg libraries, and the licence dialog lists
  the Android libraries and the system libraries of the AppImage.

## [0.3.7] - 2026-12-09

### Added

- Holiday mode now brings a small winter landscape: a strip below the player controls with a
  house, trees and a snowman, where something funny happens every now and then. Someone
  slips on the ice, a sled races past, a reindeer looks in, a penguin waddles through, a cat
  chases snowflakes, the snowman sneezes, and a few more. The scenes come at random and never
  twice in a row. While holiday mode is on, the landscape replaces the spectrum. The floating
  player shows the landscape when it is tall enough, otherwise only the snow.

### Changed

- Settings: "Holiday decorations" is now called "Holiday mode", and all on/off options in the
  settings are switches.

## [0.3.6] - 2026-12-08

### Added

- Holiday decorations from December 1 to January 6: light snow falls in the player area and a
  small decorated tree with presents sits next to the station name. The floating player shows
  the snow only. The tree is hidden in narrow windows. With reduced motion turned on in the
  system settings, the snow stands still. Settings → Holiday decorations turns it all off.
- During the same season, the search offers "Christmas" as the first quick pick. It
  disappears again after January 6.

## [0.3.5] - 2026-11-18

### Fixed

- macOS: keyboard shortcuts, both in the app and system-wide, can be changed again. Recording
  no longer depends on the clicked button having focus. A click elsewhere ends the recording.
- macOS: the floating player and "Show window" in the menu bar could open a window outside
  every screen, and the floating player grew with every start. This happened with screens of
  different pixel density, for example a Retina display next to a regular monitor. Window
  size and position are now saved in a way that does not depend on the screen, and a window
  that is off screen or larger than the screen is moved back before it is shown.

### Changed

- The floating player can be at most 960 × 360 points large.
- Both windows start once at their default size and position after this update, since the
  saved positions of earlier versions are discarded.
- macOS: the shortcut hints name Control, Option and Command, and warn that Option alone types
  characters such as @ or €.

## [0.3.3] - 2026-11-13

### Changed

- Windows shows "SysSteve" as the publisher in the installer and under installed apps. An
  existing installation updates in place as before.
- Every installer and update package now comes with a signed build provenance attestation:
  `gh attestation verify <file> --repo SysSteve/sysradio` shows that a download was built from
  this repository. See the
  [code signing policy](https://github.com/SysSteve/sysradio/blob/main/CODE_SIGNING.md).
- The Windows app declares its supported Windows versions and that it runs without
  administrator rights.

### Security

- Updated dependencies, among them the updater, the async runtime and the certificate
  checks.

## [0.3.2] - 2026-10-20

### Changed

- The update notice is a bar at the bottom of the window, visible in every section. Close it
  for now, or skip the offered version until a newer one comes out. The floating player shows
  a small update symbol.
- The first update check runs three seconds after start.

### Fixed

- The sleep timer menu was cut off by the player and partly hidden.

## [0.3.1] - 2026-10-20

### Added

- Sleep timer: the moon button in the player stops playback after 15 to 90 minutes and shows
  the minutes left.

### Changed

- README and release notes explain how to open SysRadio on current macOS versions until it is
  notarized.

## [0.3.0] - 2026-10-20

### Added

- Automatic updates: SysRadio looks for a new version on start and every six hours and offers
  it with one click ("Update now", "What's new?", "Later"). Updates are signed; SysRadio only
  installs updates signed by the project. Turn this off under Settings, or check manually under
  Settings → About.
- System requirements in the README and the release notes.

## [0.2.2] - 2026-10-20

### Fixed

- On Windows, version 0.2.0 and 0.2.1 could start with an empty window, because the interface
  asked the app for its stream proxy before the app was ready.

## [0.2.1] - 2026-10-20

### Added

- Settings → About shows the licenses of all included open-source libraries and links to the
  source code.
- If the interface cannot start, SysRadio shows the error instead of an empty window, and
  writes a log file for support (`%LOCALAPPDATA%\de.syssteve.sysradio\logs` on Windows,
  `~/Library/Logs/de.syssteve.sysradio` on macOS).

### Fixed

- The selected station shows its current name and logo after favorites are refreshed.

## [0.2.0] - 2026-10-20

### Added

- Search by country (all countries, localized names), region (DACH, Latin America), language,
  26 genres and sort order.
- HLS stations (`.m3u8`).
- Add your own stations by URL, including `.pls`, `.m3u` and `.m3u8` playlists; edit them later.
- Reorder favorites with drag and drop.
- 10-band equalizer with 12 presets and your own presets.
- Animated spectrum in the player.
- Floating player: a small, freely resizable window that stays on top.
- Customizable keyboard shortcuts, inside the app and system-wide, shown in tooltips.
- Spanish and French.
- New design.

### Changed

- Running a newer Windows installer updates SysRadio in place, without uninstalling first.

### Fixed

- Keyboard shortcuts did not work after clicking a button.

## [0.1.1] - 2026-10-20

### Fixed

- The Windows volume mixer shows "SysRadio" with its icon instead of "Microsoft Edge WebView2".

## [0.1.0] - 2026-10-20

First version: search, favorites, history, now playing, tray, media keys, autostart, English
and German.

[Unreleased]: https://github.com/SysSteve/sysradio/compare/v1.1.2...HEAD
[1.1.2]: https://github.com/SysSteve/sysradio/releases/tag/v1.1.2
[1.1.0]: https://github.com/SysSteve/sysradio/releases/tag/v1.1.0
[1.0.0]: https://github.com/SysSteve/sysradio/releases/tag/v1.0.0
[0.3.7]: https://github.com/SysSteve/sysradio/releases/tag/v0.3.7
[0.3.6]: https://github.com/SysSteve/sysradio/releases/tag/v0.3.6
[0.3.5]: https://github.com/SysSteve/sysradio/releases/tag/v0.3.5
[0.3.3]: https://github.com/SysSteve/sysradio/releases/tag/v0.3.3
[0.3.2]: https://github.com/SysSteve/sysradio/releases/tag/v0.3.2
[0.3.1]: https://github.com/SysSteve/sysradio/releases/tag/v0.3.1
[0.3.0]: https://github.com/SysSteve/sysradio/releases/tag/v0.3.0
[0.2.2]: https://github.com/SysSteve/sysradio/releases/tag/v0.2.2
[0.2.1]: https://github.com/SysSteve/sysradio/releases/tag/v0.2.1
[0.2.0]: https://github.com/SysSteve/sysradio/commits/v0.2.0
[0.1.1]: https://github.com/SysSteve/sysradio/commits/v0.1.1
[0.1.0]: https://github.com/SysSteve/sysradio/commits/v0.1.0
