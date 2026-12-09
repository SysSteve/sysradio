#!/bin/sh
# Android build and smoke test for SysRadio (POSIX sh; macOS and Linux).
#   sh scripts/android.sh check     clippy for the Android target (needs the Android toolchain) and
#                                   the release network security config against the CRL host list
#                                   of rustls-platform-verifier (scripts/android-nsc.mjs)
#   sh scripts/android.sh build     debug APK for aarch64 and x86_64 (emulator)
#   sh scripts/android.sh install   install the debug APK on the running emulator or device
#   sh scripts/android.sh smoke     play the local test stream and check the native player
#                                   (background, screen off, media keys, activity built anew or
#                                   destroyed while playing, swipe away), screenshots
#   sh scripts/android.sh tv        TV only, after smoke: the remote's D-pad from the start to
#                                   playing, search with the on-screen keyboard, settings, Back
#   sh scripts/android.sh release-check
#                                   install the signed release APK (pnpm tauri android build --apk
#                                   --target aarch64 armv7), search the directory for "jazz" and
#                                   check that HTTPS works there (certificate checks, revocation)
#
# FORM=tv runs the smoke on a TV image: no lock screen PIN, notification shade or app overview
# (TVs have none of them); everything else is the same.
# Toolchain: set JAVA_HOME, ANDROID_HOME, NDK_HOME and the NDK clang/ar variables
# (CC_<target>, AR_<target>) yourself, or point SYSRADIO_ANDROID_ENV at a file that does.
# With several devices attached, choose one with ANDROID_SERIAL.
set -eu
cd "$(dirname "$0")/.."

APP_ID=de.syssteve.sysradio
APK=src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk
SHOTS=test-results/android
BOOT_LIMIT=${BOOT_LIMIT:-60}   # seconds to wait for "UI ready"

if [ -n "${SYSRADIO_ANDROID_ENV:-}" ]; then
  # shellcheck disable=SC1090
  . "$SYSRADIO_ANDROID_ENV"
fi

need() {
  command -v "$1" >/dev/null 2>&1 || {
    echo "missing tool: $1 (see the header of scripts/android.sh)" >&2
    exit 1
  }
}

cmd_check() {
  need cargo
  need node
  node scripts/android-nsc.mjs check
  (cd src-tauri && cargo clippy -p sysradio --lib --target aarch64-linux-android -- -D warnings)
}

cmd_build() {
  need pnpm
  pnpm tauri android build --debug --apk --target aarch64 x86_64
  [ -f "$APK" ] || {
    echo "APK not found: $APK" >&2
    exit 1
  }
  ls -l "$APK"
}

# install_apk <apk>: updates the app in place. Debug and release builds are signed with different
# keys; on an emulator the other build is uninstalled first (with its data), never on a device.
install_apk() {
  if out=$(adb install -r "$1" 2>&1); then
    echo "$out"
    return
  fi
  case "$out" in
    *INSTALL_FAILED_UPDATE_INCOMPATIBLE*)
      if [ "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" != 1 ]; then
        echo "$out" >&2
        echo "a build with another signature is installed; uninstall it on the device first" >&2
        exit 1
      fi
      echo "emulator: replacing a build with another signature (debug/release)"
      adb uninstall "$APP_ID" >/dev/null
      adb install "$1"
      ;;
    *)
      echo "$out" >&2
      exit 1
      ;;
  esac
}

cmd_install() {
  need adb
  [ -f "$APK" ] || {
    echo "APK not found, run: sh scripts/android.sh build" >&2
    exit 1
  }
  install_apk "$APK"
}

# --- smoke -----------------------------------------------------------------------------------
# Plays the local test stream (scripts/test-stream.mjs, reachable from the emulator as 10.0.2.2)
# and checks what the native player has to deliver: it keeps playing with the screen off, the
# media keys disconnect and switch, and swiping the app away stops it.
STREAM_PORT=${STREAM_PORT:-8765}
SLEEP_SECONDS=${SLEEP_SECONDS:-120}   # screen-off phase (the design asks for 10 min on real devices)
STEP_LIMIT=${STEP_LIMIT:-40}          # seconds to wait for each state change
FORM=${FORM:-phone}                   # phone or tv
CDP_PORT=${CDP_PORT:-9335}            # local port for the web view's DevTools socket
PIN=4711                              # lock screen PIN, only while the screen-off phase runs

fail() {
  echo "smoke: FAILED: $1" >&2
  exit 1
}

stream_status() { curl -s --max-time 3 "http://127.0.0.1:$STREAM_PORT/status"; }
stream_bytes() { stream_status | sed -n 's/.*"bytes":\([0-9]*\).*/\1/p'; }
stream_connections() { stream_status | sed -n 's/.*"connections":\([0-9]*\).*/\1/p'; }
session_dump() { adb shell dumpsys media_session | tr -d '\r'; }

# The app's media session block: from its package line to the next session.
app_session() { session_dump | awk -v app="$APP_ID" '/^ *package=/{show=($0 ~ app)} show'; }
session_playing() { app_session | grep -q "state=PlaybackState {state=PLAYING"; }
session_has() { app_session | grep -q "$1"; }

# wait_for <what> <seconds> <command...>: polls once a second, fails after the limit.
wait_for() {
  what=$1
  limit=$2
  shift 2
  waited=0
  until "$@"; do
    [ "$waited" -ge "$limit" ] && fail "$what (not within ${limit}s)"
    sleep 1
    waited=$((waited + 1))
  done
  echo "smoke: $what (after ${waited}s)"
}

stream_idle() { [ "$(stream_connections)" = "0" ]; }
app_on_top() { adb shell dumpsys activity activities | tr -d '\r' | grep -q "topResumedActivity.*$APP_ID"; }
app_not_on_top() { ! app_on_top; }
stream_busy() { [ "$(stream_connections)" = "1" ]; }
not_playing() { ! session_playing; }
app_pid() { adb shell pidof "$APP_ID" | tr -d '\r'; }

# log_count <text>: lines with the text in the log since the start; log_above <text> <n>: more
# than n of them.
log_count() { adb logcat -d 2>/dev/null | grep -c "$1" || true; }
log_above() { [ "$(log_count "$1")" -gt "$2" ]; }

# The page's top inset (CSS) from the shell; empty or 0 means it did not arrive.
forward_devtools() {
  adb forward "tcp:$CDP_PORT" "localabstract:webview_devtools_remote_$(app_pid)" >/dev/null
}
inset_top() {
  page_eval 'getComputedStyle(document.documentElement).getPropertyValue("--sys-inset-top").trim()' 2>/dev/null | tr -d '"'
}
has_inset() { v=$(inset_top); [ -n "$v" ] && [ "$v" != 0px ] && [ "$v" != 0.00px ]; }

# The page asks the native player for the spectrum as the app does and counts what arrives; the
# native side has to follow every new activity.
spectrum_listen() {
  page_eval '(() => {
    const tauri = window.__TAURI_INTERNALS__;
    window.__smokeSpectrum = 0;
    const id = tauri.transformCallback(() => { window.__smokeSpectrum++; });
    tauri.invoke("plugin:sysradio-media|register_listener", { event: "spectrum", handler: `__CHANNEL__:${id}` })
      .then(() => tauri.invoke("plugin:sysradio-media|set_spectrum", { enabled: true }));
    return true;
  })()' >/dev/null
}
spectrum_arrives() { [ "$(page_eval 'window.__smokeSpectrum || 0' 2>/dev/null)" -gt 0 ] 2>/dev/null; }
spectrum_check() {
  spectrum_listen
  wait_for "spectrum reaches the page ($1)" "$STEP_LIMIT" spectrum_arrives
}

# new_page <what> <command...>: a system change that Android answers with a new activity in the
# running process; waits for its page and for the insets there.
new_page() {
  change=$1
  shift
  ready=$(log_count "UI ready")
  "$@"
  wait_for "new page after $change" "$BOOT_LIMIT" log_above "UI ready" "$ready"
  wait_for "inset reaches the page after $change" "$STEP_LIMIT" has_inset
}

# always_finish 1|0: the developer option "Don't keep activities". Its setting is only read when
# the system starts; the developer options switch it through ActivityManager.setAlwaysFinish,
# whose binder code differs between Android versions and is read from the device's framework.
always_finish() {
  if [ -z "${finish_code:-}" ]; then
    dir=$(mktemp -d)
    adb pull /system/framework/framework.jar "$dir/" >/dev/null 2>&1
    (cd "$dir" && unzip -q framework.jar 'classes*.dex')
    dexdump="$(ls -d "$ANDROID_HOME"/build-tools/*/ | tail -1)dexdump"
    finish_code=$(for dex in "$dir"/classes*.dex; do "$dexdump" "$dex"; done 2>/dev/null |
      awk '/TRANSACTION_setAlwaysFinish/ { found = 1 } found && /value/ { print $3; exit }')
    rm -rf "$dir"
    [ -n "$finish_code" ] || fail "ActivityManager.setAlwaysFinish not found on the device"
  fi
  adb shell service call activity "$finish_code" i32 "$1" >/dev/null
}

selected_tab() { page_eval 'document.querySelector("[role=tab][aria-selected=true]")?.id' 2>/dev/null | tr -d '"'; }
on_settings() { [ "$(selected_tab)" = tab-settings ]; }
on_favorites() { [ "$(selected_tab)" = tab-favorites ]; }

# back_to_favorites <when>: Back reaches the page in every activity (the media plugin's event):
# from the settings it returns to the favourites, once, and the app stays in front.
back_to_favorites() {
  page_eval 'document.getElementById("tab-settings").click()' >/dev/null
  wait_for "settings open ($1)" "$STEP_LIMIT" on_settings
  adb shell input keyevent KEYCODE_BACK
  wait_for "back button returns to the favourites ($1)" "$STEP_LIMIT" on_favorites
  sleep 2
  app_on_top || fail "back button on the settings left the app ($1)"
}

# back_and_reopen <when>: the back button on the start level sends the app to the background (it
# must not end the process); the radio goes on and opening the app again finds it playing.
back_and_reopen() {
  pid=$(app_pid)
  adb shell input keyevent KEYCODE_BACK
  wait_for "back button leaves the app ($1)" "$STEP_LIMIT" app_not_on_top
  [ "$(app_pid)" = "$pid" ] || fail "back button ended the process ($1)"
  session_playing || fail "radio stopped when the app went to the background ($1)"
  echo "smoke: back button moves to the background, process $pid and the radio go on ($1)"
  adb shell am start -W -n "$APP_ID/.MainActivity" >/dev/null
  # Waits for the state instead of looking once after a fixed pause (the activity may take a
  # moment to come back on a busy emulator).
  wait_for "app is in front again ($1)" "$STEP_LIMIT" app_on_top
  [ "$(app_pid)" = "$pid" ] || fail "reopening started a new process ($1)"
  wait_for "radio still plays after reopening ($1)" "$STEP_LIMIT" session_playing
}

shot() {
  adb exec-out screencap -p >"$SHOTS/$1.png"
  echo "smoke: screenshot $PWD/$SHOTS/$1.png"
}

# Three favourites on the test stream and "resume on start" (seed_store false: only selected).
seed_store() {
  node -e '
    const station = (id, name) => ({
      id, name, url: "http://10.0.2.2:" + process.argv[1] + "/stream", homepage: "", favicon: "",
      tags: [], country: "", countryCode: "", language: "", codec: "MP3", bitrate: 32,
    });
    // Three, so a media key that switched twice would land on SmokeC and be seen.
    const favorites = [
      station("smoke:a", "SmokeA"), station("smoke:b", "SmokeB"), station("smoke:c", "SmokeC"),
    ];
    console.log(JSON.stringify({
      settings: { resumeOnStart: process.argv[2] !== "false", lastStationId: "smoke:a", autoUpdate: false },
      library: { favorites, recent: [] },
    }));
  ' "$STREAM_PORT" "${1:-true}" >"$SHOTS/seed.json"
  adb push "$SHOTS/seed.json" /data/local/tmp/sysradio-seed.json >/dev/null
  # The store file lives in the app's data directory, which is the working directory of run-as.
  adb shell run-as "$APP_ID" cp /data/local/tmp/sysradio-seed.json sysradio.json
  adb shell rm /data/local/tmp/sysradio-seed.json
}

# A fresh process with the seeded store, then wait for the page ("UI ready" in the log).
start_app() {
  adb shell am force-stop "$APP_ID"
  seed_store
  adb logcat -c -b main,system,crash
  adb shell am start -W -n "$APP_ID/.MainActivity" >/dev/null
  waited=0
  until adb logcat -d 2>/dev/null | grep -q "UI ready"; do
    if [ "$waited" -ge "$BOOT_LIMIT" ]; then
      echo "smoke: no \"UI ready\" within ${BOOT_LIMIT}s" >&2
      adb logcat -d | tail -40 >&2
      exit 1
    fi
    sleep 1
    waited=$((waited + 1))
  done
  echo "smoke: UI ready after ${waited}s"
}

cmd_smoke() {
  need adb
  need node
  need curl
  mkdir -p "$SHOTS"
  size=$(adb shell wm size | tr -d '\r' | tail -1)
  width=$(echo "$size" | sed -n 's/.*: \([0-9]*\)x\([0-9]*\).*/\1/p')
  height=$(echo "$size" | sed -n 's/.*: \([0-9]*\)x\([0-9]*\).*/\2/p')

  node scripts/test-stream.mjs "$STREAM_PORT" 0.0.0.0 >"$SHOTS/test-stream.log" 2>&1 &
  stream_pid=$!
  # Whatever happens, stop the test stream, take the PIN lock off the device again and give it
  # back its display density, font size and activity handling.
  font_scale=$(adb shell settings get system font_scale | tr -d '\r')
  case "$font_scale" in '' | null) font_scale=1.0 ;; esac
  # Bold text; deleting the setting goes unnoticed by the system, so it is always set.
  font_weight=$(adb shell settings get secure font_weight_adjustment | tr -d '\r')
  case "$font_weight" in '' | null) font_weight=0 ;; esac
  trap 'kill "$stream_pid" 2>/dev/null || true; adb shell locksettings clear --old "$PIN" >/dev/null 2>&1 || true; adb shell wm density reset >/dev/null 2>&1 || true; adb shell settings put system font_scale "$font_scale" >/dev/null 2>&1 || true; adb shell settings put secure font_weight_adjustment "$font_weight" >/dev/null 2>&1 || true; [ -z "${finish_code:-}" ] || adb shell service call activity "$finish_code" i32 0 >/dev/null 2>&1 || true' EXIT INT TERM
  wait_for "test stream is up" 10 sh -c "curl -s --max-time 2 http://127.0.0.1:$STREAM_PORT/status >/dev/null"

  adb shell input keyevent KEYCODE_WAKEUP
  adb shell wm dismiss-keyguard
  start_app

  # 0. Phone: the status bar height reaches the page as --sys-inset-top.
  forward_devtools
  if [ "$FORM" != tv ]; then
    wait_for "status bar inset reaches the page" "$STEP_LIMIT" has_inset
    shot insets
  fi

  # 1. The native player plays, and the session carries the station (title: station or stream title).
  wait_for "media session is PLAYING" "$STEP_LIMIT" session_playing
  wait_for "session shows SmokeA" "$STEP_LIMIT" session_has "SmokeA"
  wait_for "test stream has one connection" "$STEP_LIMIT" stream_busy
  bytes=$(stream_bytes)
  sleep 5
  [ "$(stream_bytes)" -gt "$bytes" ] || fail "byte counter does not rise while playing"
  echo "smoke: bytes rise while playing"
  shot smoke
  [ "$FORM" = tv ] || spectrum_check "first page"
  # ICY titles of the test stream arrive through the proxy; the session shows them without a reconnect.
  wait_for "session shows a stream title" "$STEP_LIMIT" session_has "Test Title"
  stream_busy || fail "title change reconnected the stream"
  echo "smoke: title update without reconnect"

  # The stream drops and comes back: the native player reconnects by itself (1, 2, 4, 8 s waits).
  kill "$stream_pid" 2>/dev/null || true
  wait "$stream_pid" 2>/dev/null || true
  sleep 3
  node scripts/test-stream.mjs "$STREAM_PORT" 0.0.0.0 >>"$SHOTS/test-stream.log" 2>&1 &
  stream_pid=$!
  # The waits between attempts add up to 30 s (Retry.DELAYS_MS), on top of the usual step limit.
  wait_for "native player reconnects after the stream dropped" "$((STEP_LIMIT + 30))" stream_busy
  wait_for "session is PLAYING again" "$STEP_LIMIT" session_playing

  # 2. Screen off behind a real lock screen (TVs have none): the radio keeps playing in the
  #    foreground service.
  [ "$FORM" = tv ] || adb shell locksettings set-pin "$PIN" >/dev/null
  adb shell input keyevent KEYCODE_SLEEP
  sleep 3
  before=$(stream_bytes)
  echo "smoke: screen off, waiting ${SLEEP_SECONDS}s"
  sleep "$SLEEP_SECONDS"
  after=$(stream_bytes)
  [ $((after - before)) -gt $((SLEEP_SECONDS * 2000)) ] || fail "stream stalled with the screen off ($before -> $after bytes)"
  session_playing || fail "session is not PLAYING after the screen-off phase"
  echo "smoke: still playing after ${SLEEP_SECONDS}s with the screen off ($before -> $after bytes)"
  adb shell input keyevent KEYCODE_WAKEUP
  sleep 2
  if [ "$FORM" != tv ]; then
    shot lockscreen
    adb shell input swipe $((width / 2)) $((height * 8 / 10)) $((width / 2)) $((height / 5)) 200
    sleep 1
    adb shell input text "$PIN"
    adb shell input keyevent KEYCODE_ENTER
    sleep 2
    adb shell locksettings clear --old "$PIN" >/dev/null
    adb shell cmd statusbar expand-notifications
    sleep 2
    shot notification
    adb shell cmd statusbar collapse
    sleep 1
  fi

  # 3. Pause disconnects (stop means disconnect); play starts live again.
  adb shell input keyevent KEYCODE_MEDIA_PAUSE
  wait_for "media key pause leaves PLAYING" "$STEP_LIMIT" not_playing
  wait_for "stream is disconnected" "$STEP_LIMIT" stream_idle
  bytes=$(stream_bytes)
  sleep 4
  [ "$(stream_bytes)" = "$bytes" ] || fail "byte counter still rises after pause"
  echo "smoke: pause disconnects, counter stands still"
  adb shell input keyevent KEYCODE_MEDIA_PLAY
  wait_for "media key play reconnects" "$STEP_LIMIT" session_playing
  wait_for "stream is connected again" "$STEP_LIMIT" stream_busy

  # 4. Next switches to the second favourite, exactly once (the page must not switch as well).
  adb shell input keyevent KEYCODE_MEDIA_NEXT
  wait_for "media key next shows SmokeB" "$STEP_LIMIT" session_has "SmokeB"
  wait_for "SmokeB plays" "$STEP_LIMIT" session_playing
  wait_for "exactly one connection after switching" "$STEP_LIMIT" stream_busy
  sleep 3
  session_has "SmokeC" && fail "media key next switched twice (SmokeC)"
  session_has "SmokeB" || fail "media key next did not stay on SmokeB"
  echo "smoke: media key next switched exactly once"
  adb shell input keyevent KEYCODE_MEDIA_PREVIOUS
  wait_for "media key previous shows SmokeA" "$STEP_LIMIT" session_has "SmokeA"
  shot switched

  # 5. Back button: from the settings to the favourites, then on the start level to the background
  #    (it must not end the process); the radio goes on and opening the app again finds it playing.
  back_to_favorites "first activity"
  back_and_reopen "start level"
  shot reopened
  echo "smoke: reopened in the same process, still playing"
  smoke_log_check

  # 6. Phone: display density, font size and text weight change while the radio plays. Android
  #    builds the activity anew in the same process for each (the web view only renders them
  #    right when it is new); the new page gets the insets again, and Back there still only moves
  #    the app to the background.
  if [ "$FORM" != tv ]; then
    density=$(adb shell wm density | tr -d '\r' | sed -n 's/^Physical density: //p')
    if [ "$font_weight" = 300 ]; then bold=0; else bold=300; fi
    new_page "a density change" adb shell wm density $((density + 60))
    shot density
    new_page "the density is back" adb shell wm density reset
    new_page "a font size change" adb shell settings put system font_scale 1.3
    new_page "the font size is back" adb shell settings put system font_scale "$font_scale"
    new_page "a text weight change" adb shell settings put secure font_weight_adjustment "$bold"
    new_page "the text weight is back" adb shell settings put secure font_weight_adjustment "$font_weight"
    spectrum_check "recreated activity"
    back_to_favorites "recreated activity"
    back_and_reopen "after a recreated activity"
    smoke_log_check
  fi

  # 7. "Don't keep activities" (developer option): Android destroys the activity as soon as it
  #    leaves the screen, as it may do on its own (memory, system changes) while the playback
  #    service keeps the process. The radio goes on, opening the app builds a new page in the same
  #    process, and Back works there as well.
  always_finish 1
  pid=$(app_pid)
  kept=$(log_count "activity destroyed, process kept")
  adb shell input keyevent KEYCODE_HOME
  wait_for "activity destroyed, process kept" "$STEP_LIMIT" log_above "activity destroyed, process kept" "$kept"
  [ "$(app_pid)" = "$pid" ] || fail "destroying the activity ended the process"
  session_playing || fail "radio stopped when the activity was destroyed"
  ready=$(log_count "UI ready")
  adb shell am start -W -n "$APP_ID/.MainActivity" >/dev/null
  wait_for "new page ready in the same process" "$BOOT_LIMIT" log_above "UI ready" "$ready"
  [ "$(app_pid)" = "$pid" ] || fail "reopening after the activity was destroyed started a new process"
  wait_for "radio still plays in the new page" "$STEP_LIMIT" session_playing
  [ "$FORM" = tv ] || wait_for "inset reaches the new page" "$STEP_LIMIT" has_inset
  [ "$FORM" = tv ] || spectrum_check "activity built again"
  shot recreated
  back_to_favorites "activity built again"
  kept=$(log_count "activity destroyed, process kept")
  adb shell input keyevent KEYCODE_BACK
  wait_for "back button leaves the new page" "$STEP_LIMIT" app_not_on_top
  wait_for "activity destroyed again, process kept" "$STEP_LIMIT" log_above "activity destroyed, process kept" "$kept"
  [ "$(app_pid)" = "$pid" ] || fail "back button in the new page ended the process"
  session_playing || fail "radio stopped after back in the new page"
  echo "smoke: activity destroyed and built again in process $pid, the radio goes on"
  # While the app is meant to run, any crash fails the smoke, native ones included.
  smoke_log_check
  if [ "$FORM" = tv ]; then
    always_finish 0
    echo "smoke: ok (tv)"
    return
  fi

  # 8. Swiping the app away from the overview stops the radio (by design), here with
  #    the activity already destroyed. TVs have no overview to swipe in.
  adb shell input keyevent KEYCODE_APP_SWITCH
  sleep 2
  shot overview
  adb shell input swipe $((width / 2)) $((height * 6 / 10)) $((width / 2)) $((height / 10)) 200
  wait_for "swiping the app away stops the radio" "$STEP_LIMIT" not_playing
  wait_for "stream is disconnected after swiping away" "$STEP_LIMIT" stream_idle
  adb shell input keyevent KEYCODE_HOME
  always_finish 0

  smoke_log_check
  echo "smoke: ok"
}

# Crashes and Rust panics anywhere in the log since the start. The crash buffer as well: native
# crashes (Rust, WebView, an exit racing native threads) never show up as Java exceptions.
smoke_log_check() {
  log=$(adb logcat -d -b main,system,crash)
  if echo "$log" | grep -E "FATAL EXCEPTION|panicked at|AndroidRuntime: Shutting down|frontend error|Fatal signal|FORTIFY"; then
    fail "crash or panic found in the log"
  fi
}


# --- tv --------------------------------------------------------------------------------------
# The remote on a TV image: D-pad keys only, from the start to playing, search with the
# on-screen keyboard, the settings and Back. The page is read through the web view's DevTools
# socket (debug builds), so every step checks where the focus is. Screenshots: a4-tv-*.png.

# page_eval <expression>: evaluates in the app's page, prints the value as JSON.
page_eval() {
  node --input-type=module -e '
    const [port, expression] = process.argv.slice(1);
    const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    const page = pages.find((p) => p.type === "page");
    if (!page) throw new Error("no page on the DevTools socket");
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate",
      params: { expression, returnByValue: true } }));
    ws.onmessage = (m) => {
      const r = JSON.parse(m.data);
      if (r.id !== 1) return;
      console.log(JSON.stringify(r.result?.result?.value ?? null));
      process.exit(0);
    };
    setTimeout(() => { console.error("page_eval: no answer"); process.exit(1); }, 5000);
  ' "$CDP_PORT" "$1"
}

# Name of the focused control: aria-label, its <label>, or its text.
focused() {
  page_eval '(() => { const e = document.activeElement; return (e?.getAttribute("aria-label") ?? e?.labels?.[0]?.textContent ?? e?.textContent ?? "").trim(); })()' | tr -d '"'
}

keyboard_shown() { adb shell dumpsys input_method | tr -d '\r' | grep -q "mInputShown=true"; }

# key <KEYCODE> [times]: presses a key on the remote and waits for the page to settle.
key() {
  n=${2:-1}
  while [ "$n" -gt 0 ]; do
    adb shell input keyevent "$1"
    n=$((n - 1))
  done
  sleep 1
}

# key_until <KEYCODE> <pattern> [limit]: presses until the focused control matches.
key_until() {
  tries=0
  until focused | grep -Eq "$2"; do
    [ "$tries" -ge "${3:-10}" ] && fail "focus never reached /$2/ with $1 (now: $(focused))"
    adb shell input keyevent "$1"
    # An emulator handles keys with some delay; reading too early would press once too often.
    sleep 1.5
    tries=$((tries + 1))
  done
  echo "tv: focus on \"$(focused)\""
}

cmd_tv() {
  need adb
  need node
  need curl
  mkdir -p "$SHOTS"
  node scripts/test-stream.mjs "$STREAM_PORT" 0.0.0.0 >"$SHOTS/test-stream.log" 2>&1 &
  stream_pid=$!
  trap 'kill "$stream_pid" 2>/dev/null || true; adb forward --remove "tcp:$CDP_PORT" >/dev/null 2>&1 || true' EXIT INT TERM
  wait_for "test stream is up" 10 sh -c "curl -s --max-time 2 http://127.0.0.1:$STREAM_PORT/status >/dev/null"

  adb shell am force-stop "$APP_ID"
  # Selected, not playing: the focus has to start on the play button.
  seed_store false
  adb shell input keyevent KEYCODE_WAKEUP
  adb logcat -c
  adb shell am start -W -n "$APP_ID/.MainActivity" >/dev/null
  wait_for "UI ready" "$BOOT_LIMIT" sh -c 'adb logcat -d 2>/dev/null | grep -q "UI ready"'
  pid=$(adb shell pidof "$APP_ID" | tr -d '\r')
  adb forward "tcp:$CDP_PORT" "localabstract:webview_devtools_remote_$pid" >/dev/null
  sleep 2

  form=$(page_eval 'document.documentElement.dataset.form' | tr -d '"')
  [ "$form" = tv ] || fail "the page runs as form \"$form\", not tv"
  echo "tv: form tv"
  key_until KEYCODE_DPAD_DOWN '^(Play|Abspielen|Reproducir|Lire)$' 0
  shot a4-tv-start

  key KEYCODE_DPAD_CENTER
  wait_for "OK on the play button plays" "$STEP_LIMIT" session_playing
  shot a4-tv-playing

  # Into the list (right, past the transport buttons), up to a station.
  key_until KEYCODE_DPAD_RIGHT '^(Add a station by URL|Sender per Adresse hinzufügen)$' 6
  key_until KEYCODE_DPAD_UP '^(Play SmokeC|SmokeC abspielen)$' 3
  shot a4-tv-list
  key KEYCODE_DPAD_CENTER
  wait_for "OK on SmokeC plays it" "$STEP_LIMIT" session_has "SmokeC"

  # The media key switches once (to SmokeA, the queue wraps), the page does not switch as well.
  adb shell input keyevent KEYCODE_MEDIA_NEXT
  wait_for "media key next shows SmokeA" "$STEP_LIMIT" session_has "SmokeA"
  sleep 3
  session_has "SmokeB" && fail "media key next switched twice"
  echo "tv: media key next switched exactly once"

  # Search: up to the tabs, right to Search, down into the field, OK opens the keyboard.
  key_until KEYCODE_DPAD_UP '^(Favorites|Favoriten|Favoritos|Favoris)$' 6
  key KEYCODE_DPAD_RIGHT
  key KEYCODE_DPAD_DOWN
  [ "$(page_eval 'document.activeElement?.type')" = '"search"' ] || fail "the search field has no focus ($(focused))"
  # Passing through the field leaves the keyboard closed (it would take over the D-pad).
  keyboard_shown && fail "the keyboard opened without OK"
  key KEYCODE_DPAD_CENTER
  sleep 1
  keyboard_shown || fail "OK did not open the keyboard"
  echo "tv: OK opens the on-screen keyboard"
  shot a4-tv-keyboard
  adb shell input text "jazz"
  key KEYCODE_ENTER
  sleep 3
  # Back closes the keyboard; down leaves the field for the results.
  keyboard_shown && key KEYCODE_BACK
  key_until KEYCODE_DPAD_DOWN '(Play|abspielen) .*[Jj]azz|[Jj]azz.*(abspielen|Play)' 10
  key KEYCODE_DPAD_RIGHT
  focused | grep -Eq 'favou?rites|Favoriten' || fail "right of a result is not its star ($(focused))"
  shot a4-tv-search

  # Settings and back. Up passes the search field without opening the keyboard.
  key_until KEYCODE_DPAD_UP '^(Search|Suchen|Buscar|Rechercher)$' 10
  keyboard_shown && fail "the keyboard opened on the way up"
  key_until KEYCODE_DPAD_RIGHT '^(Settings|Einstellungen|Ajustes|Paramètres)$' 5
  key KEYCODE_DPAD_DOWN 2
  shot a4-tv-settings
  key KEYCODE_BACK
  [ "$(page_eval 'document.querySelector("[role=tab][aria-selected=true]")?.id')" = '"tab-favorites"' ] ||
    fail "Back did not return to the favourites"
  echo "tv: Back returns to the favourites"
  shot a4-tv-back

  # The launcher shows the banner.
  adb shell input keyevent KEYCODE_HOME
  sleep 3
  shot a4-tv-launcher
  smoke_log_check
  echo "tv: ok"
}

# --- release-check ---------------------------------------------------------------------------
# The signed release APK, which the smoke cannot cover: it is not debuggable (no DevTools socket,
# no run-as) and its network security config is the strict one. The page is read through the
# accessibility tree instead. Catches HTTPS failures that only the release build has (in December
# 2026 every Let's Encrypt host failed as "Revoked" because CRL fetches were blocked).
RELEASE_APK=src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk

# ui_nodes: one line per node on the screen: class, label (text or description), centre x and y.
ui_nodes() {
  adb shell uiautomator dump /sdcard/sysradio-ui.xml >/dev/null 2>&1 || return 0
  adb exec-out cat /sdcard/sysradio-ui.xml | node -e '
    let xml = "";
    process.stdin.on("data", (d) => (xml += d)).on("end", () => {
      for (const [node] of xml.matchAll(/<node [^>]*>/g)) {
        const attr = (k) => new RegExp(` ${k}="([^"]*)"`).exec(node)?.[1] ?? "";
        const b = attr("bounds").match(/\d+/g)?.map(Number) ?? [0, 0, 0, 0];
        const label = attr("text") || attr("content-desc");
        console.log([attr("class"), label, (b[0] + b[2]) >> 1, (b[1] + b[3]) >> 1].join("\t"));
      }
    });'
}
# ui_count <class> <pattern>: nodes of the class whose label (lower case) matches.
ui_count() {
  ui_nodes | awk -F '\t' -v c="$1" -v p="$2" '$1 == c && tolower($2) ~ p { n++ } END { print n + 0 }'
}
ui_above() { [ "$(ui_count "$1" "$2")" -gt "$3" ]; }
# ui_tap <class> <pattern>: taps the first node of the class whose label matches.
ui_tap() {
  pos=$(ui_nodes | awk -F '\t' -v c="$1" -v p="$2" '$1 == c && tolower($2) ~ p { print $3, $4; exit }')
  [ -n "$pos" ] || fail "nothing to tap: $1 /$2/"
  # shellcheck disable=SC2086
  adb shell input tap $pos
}

JAZZ_STATION='^play .*jazz|jazz.* abspielen$' # a station's play button (en, de)
TLS_ERRORS='failed to verify TLS certificate|server list unavailable|streamproxy::directory.* failed:'

cmd_release_check() {
  need adb
  need node
  [ -f "$RELEASE_APK" ] || {
    echo "release APK not found, run: pnpm tauri android build --apk --target aarch64 armv7" >&2
    exit 1
  }
  mkdir -p "$SHOTS"
  install_apk "$RELEASE_APK"
  adb shell input keyevent KEYCODE_WAKEUP
  adb shell wm dismiss-keyguard
  adb shell am force-stop "$APP_ID"
  adb logcat -c -b main,system,crash
  adb shell am start -W -n "$APP_ID/.MainActivity" >/dev/null
  wait_for "UI ready (release)" "$BOOT_LIMIT" log_above "UI ready" 0
  pid=$(app_pid)
  # The web view builds its accessibility tree once asked for it.
  wait_for "the page's tabs are readable" "$STEP_LIMIT" ui_above android.widget.TabWidget '' 0

  ui_tap android.view.View '^(search|suchen|buscar|rechercher)$'
  wait_for "the search field is there" "$STEP_LIMIT" ui_above android.widget.EditText '' 0
  ui_tap android.widget.EditText ''
  adb shell input text jazz
  adb shell input keyevent KEYCODE_ENTER
  wait_for "the directory finds jazz stations" "$STEP_LIMIT" ui_above android.widget.Button "$JAZZ_STATION" 4
  keyboard_shown && adb shell input keyevent KEYCODE_BACK # the keyboard would hide the results
  sleep 3                                                 # station logos load through the proxy
  shot release-check
  if adb logcat -d | grep -E "$TLS_ERRORS"; then
    fail "HTTPS failed in the release build (log above)"
  fi
  # Crashes of the app only: uiautomator runs as a process of its own and logs its exit.
  [ "$(app_pid)" = "$pid" ] || fail "the app process ended or restarted during the check"
  if adb logcat -d -b main,system,crash --pid="$pid" |
    grep -E "FATAL EXCEPTION|panicked at|frontend error|Fatal signal|FORTIFY"; then
    fail "crash or panic found in the log"
  fi
  echo "release-check: ok"
}

case "${1:-}" in
  check) cmd_check ;;
  build) cmd_build ;;
  install) cmd_install ;;
  smoke) cmd_smoke ;;
  tv) cmd_tv ;;
  release-check) cmd_release_check ;;
  *)
    echo "usage: sh scripts/android.sh check|build|install|smoke|tv|release-check" >&2
    exit 2
    ;;
esac
