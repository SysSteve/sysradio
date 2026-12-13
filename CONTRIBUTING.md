# Contributing to SysRadio

Thanks for helping! A few notes keep things smooth.

## Reporting bugs and ideas

Open an [issue](https://github.com/SysSteve/sysradio/issues). For bugs, include your system
(Windows or macOS version; on Linux the distribution, the desktop, X11 or Wayland and whether
you use the AppImage, deb or rpm; on Android the device and Android version), the SysRadio
version (Settings → About) and, if it is about a station, its name or stream URL.

## Pull requests

1. Fork, create a branch, make your change.
2. Keep the checks green before you push:

   ```bash
   pnpm check                 # format, types, unit tests, Rust tests of the proxy
   pnpm check:rust            # the whole Rust app (fmt, clippy, tests) in Docker
   pnpm test:e2e:docker       # browser and accessibility tests in Docker
   ```

   The browser tests build the UI on the host and run Playwright in Docker. Linux
   `node_modules` live in the named volumes `sysradio-e2e-modules` and `sysradio-e2e-cache`
   (installed from the lockfile on the first run and whenever it changes), so your own
   `node_modules` is never touched. The first run downloads the Playwright image, which
   takes a while. To start clean: `docker volume rm sysradio-e2e-modules sysradio-e2e-cache`.

3. If your change touches Linux, Android or iOS, run the checks for that platform too (see
   below).
4. Describe what changed and why.

Guidelines:

- **Accessibility is required** (WCAG 2.2 AA): everything works with the keyboard, has a
  visible focus and a label; new views go into `e2e/a11y.spec.ts`.
- **Texts** live in `src/lib/i18n/`. German is the source and every translation must have
  every key. Never write user-facing text directly into components.
- **Design** uses the tokens in `brand/tokens.json` (`pnpm tokens` regenerates the CSS).
- **Privacy:** no tracking, no analytics, no new network services without discussion.
- Code, comments and commit messages in English.

## Releases

Publishing a (non-pre-release) GitHub release automatically opens the matching pull request in
`microsoft/winget-pkgs` (workflow `winget`). To run it again, for example after a failure, use
Actions, "winget", "Run workflow" and enter the version without the `v`. Pre-releases are
skipped, and the workflow does nothing when an open pull request or the version already exists.

## Platform checks

The desktop UI is the same everywhere, but Linux, Android and iOS each have their own shell
code, so they have their own checks. All of them play `scripts/test-stream.mjs`, a small local
radio stream without dependencies: a looping test tone with ICY titles that change every few
seconds, which also counts the bytes it has sent. That way the checks see whether audio really
flows, without depending on a real station. You can run it on its own:
`node scripts/test-stream.mjs [port] [host]`, then `GET /status`.

**Linux** (Docker, on any host):

```bash
pnpm smoke:linux                     # the real app on a virtual screen with D-Bus and a
                                     # PulseAudio null sink: UI ready, audio flows, mixer name,
                                     # MPRIS title, PlayPause
sh scripts/linux-packages.sh         # builds AppImage, deb and rpm and runs the smoke test
                                     # against each installed package on Ubuntu 22.04 and 24.04
                                     # and Fedora
sh scripts/app-docker.sh             # starts the app for a few seconds and saves a screenshot
```

`linux-packages.sh` takes `ARCH=amd64|arm64`, `BUNDLES=deb,rpm`, `DISTROS` and `KINDS`; the
header of the script explains them. Building amd64 packages on an ARM host runs emulated and
takes about an hour, and the AppImage cannot be built that way. Tray, Wayland and screen
readers cannot be tested in a container; check those on a real desktop.

**Android** (needs JDK, Android SDK and NDK; see the header of `scripts/android.sh` for the
environment variables, or point `SYSRADIO_ANDROID_ENV` at a file that sets them):

```bash
pnpm check:rust:android              # clippy for the Android target
sh scripts/android.sh build          # debug APK for devices (aarch64) and the emulator (x86_64)
sh scripts/android.sh install        # onto the running emulator or device
sh scripts/android.sh smoke          # plays the test stream; screen off, media keys, swipe away
FORM=tv sh scripts/android.sh smoke  # the same on an Android TV image
sh scripts/android.sh tv             # after the smoke on TV: remote control from start to playing
```

The native player lives in the local Tauri plugin [`plugins/media`](plugins/media/README.md)
(Kotlin for Android, Swift for iOS). Its README describes the contract between web view and
native side and how to run the Kotlin and Swift unit tests. Logic that exists in TypeScript,
Kotlin and Swift alike (next and previous station, equalizer filters) is pinned by shared
fixtures in `plugins/media/fixtures/`; change them together.

**iOS** (macOS with Xcode):

```bash
sh scripts/ios-sim.sh                # builds for the simulator, plays the test stream and checks
                                     # that it keeps playing in the background; no Apple ID needed
```

Never commit a team ID in the Xcode project: a unit test fails if `DEVELOPMENT_TEAM` is set in
`project.pbxproj`. For your own iPhone, use `scripts/ios-device.sh` as described in the
[README](README.md#iphone-build-it-yourself).

In the browser, `pnpm dev` shows the phone and TV layouts with `?simulate=phone` and
`?simulate=tv`; `?simulate=wayland` and `?simulate=notify` show the Wayland shortcut hint and
the update notice of the deb and rpm packages.

By contributing you agree that your contribution is licensed under the MIT License.
