# tauri-plugin-sysradio-media

Native playback for the mobile apps. The web view only controls and mirrors the player; the
native side plays the address of the local stream proxy and keeps going with the screen off,
in the background and from the lock screen, notification and Bluetooth.

- `src/` Rust: commands the web view may call (`build.rs`, `permissions/default.toml`), and
  `Media::configure` / `Media::title`, which only the Rust shell calls.
- `android/` Kotlin: `MediaPlugin` (talks to the web view) and `PlaybackService` (Media3
  `MediaSessionService`, foreground service of type `mediaPlayback`).
- `ios/` Swift package (AVPlayer): `MediaPlugin` (web view), `RadioEngine` (audio session `.playback`,
  Now Playing, remote commands, interruptions, reconnects, sleep timer), `Logic` (next/previous,
  waits, proxy URLs). No equalizer or spectrum on iOS (`set_eq`/`set_spectrum` are ignored).
- `fixtures/neighbour.json` pins the rule for "next" and "previous" for the TypeScript
  (`src/lib/library.test.ts`) and the Kotlin tests alike.

## Contract

| Direction         | Name                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Data                                                                                                                                                                           |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| web view → native | `play`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `{ station: { id, name, url, hls, artworkUrl } }`; the native side builds `${base}/stream?t&u&s` or `/hls?t&u`                                                                 |
| web view → native | `stop`, `set_volume {volume, muted}`, `set_queue {stations}`, `set_sleep_timer {untilMs \| null}`, `set_eq`, `set_spectrum`, `get_state`, `device_info` → `{tv, distribution}` (`distribution`: `"github"` for the GitHub APK or a debug build, `"store"` for a store build re-signed by the store; stores handle updates), `move_to_back` (Android), `quit` (Android: ends task and process), `set_keep_awake {on}` (stage: Android window flag alongside the TV's own reason, iOS idle timer), `set_immersive {on}` (stage: Android hides the system bars, no-op on iOS) |                                                                                                                                                                                |
| Rust → native     | `configure {base, token}`, `title {session, title}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | the title counts for the current session only                                                                                                                                  |
| native → web view | event `state`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `{ status, stationId, title, sleepUntil }`                                                                                                                                     |
| native → web view | event `spectrum` (Android)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `{ bins[128], sampleRate }`, 0..255 like `getByteFrequencyData`, about 20 per second, only after `set_spectrum`                                                                |
| native → web view | event `back` (Android)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `{}`: the hardware back button, in every activity of the process (Tauri's own back button event reaches only the first one); without a listener the app goes to the background |

"Stop means disconnect": pause, stop, unplugged headphones, lost audio focus and an expired
sleep timer all disconnect. Playing always starts live. Dropped streams reconnect after 1, 2,
4, 8 and 15 seconds; the native side does this without the web view.

## Equalizer and spectrum (Android)

`set_eq {enabled, gains[10], preGainDb}` goes to the service, where `EqProcessor` (a Media3 audio
processor in the sink) filters with ten biquads (`Biquad`, formulas of the Web Audio
specification; bands, types and Q as in `src/lib/eq.ts`). Changes glide over about 20 ms; a flat
curve leaves the audio untouched. The settings live in the service and apply to every station.

`set_spectrum {enabled}` starts a tap behind the equalizer: 256 samples, Blackman window, FFT,
smoothing and dB mapping like the web `AnalyserNode` (`SpectrumAnalyzer`), 128 bins. Plugin and
service share the process, so the bins travel through the object `SpectrumHub`, not through the
session. The tap only runs while the app is in front. iOS has neither yet.

`fixtures/biquad.json` holds frequency responses measured with Chromium's `BiquadFilterNode`
(`fixtures/biquad-fixture.mjs` regenerates it); the Kotlin and Vitest tests check the formulas
against it.

## Tests

```sh
cd ios && xcodebuild test -scheme tauri-plugin-sysradio-media \
  -destination 'platform=iOS Simulator,name=iPhone 17'   # needs one `cargo build` for iOS first (creates .tauri/)
```

The Swift tests read `fixtures/neighbour.json` too.

```sh
# needs JDK, Android SDK and NDK; see the toolchain note at the top of scripts/android.sh
sh scripts/android.sh build                   # generates the Gradle wiring for the plugin
cd src-tauri/gen/android && ./gradlew :tauri-plugin-sysradio-media:testDebugUnitTest
```
