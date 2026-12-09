# Changelog

All notable changes to SysRadio. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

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

[Unreleased]: https://github.com/SysSteve/sysradio/compare/v0.3.7...HEAD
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
