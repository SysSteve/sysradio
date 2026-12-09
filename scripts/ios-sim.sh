#!/bin/sh
# iOS Simulator smoke test for SysRadio (POSIX sh; macOS only, needs Xcode).
#   sh scripts/ios-sim.sh            build, install, start, wait for "UI ready", screenshot,
#                                    then play the local test stream natively and keep it
#                                    playing in the background (AVPlayer, UIBackgroundModes audio)
#   sh scripts/ios-sim.sh --no-build reuse the app built last time
#
# Environment: SIM_NAME (default "iPhone 17"), BOOT_LIMIT (seconds to wait for "UI ready",
# default 90), STREAM_PORT (test stream on the Mac, default 18765; the simulator shares the
# network of the Mac), BG_SECONDS (time in the background, default 60), SHOTS (default
# test-results/ios). Needs no Apple account; nothing is signed.
set -eu
cd "$(dirname "$0")/.."

APP_ID=de.syssteve.sysradio
SIM_NAME=${SIM_NAME:-iPhone 17}
BOOT_LIMIT=${BOOT_LIMIT:-90}
STREAM_PORT=${STREAM_PORT:-18765}
BG_SECONDS=${BG_SECONDS:-60}
SHOTS=${SHOTS:-$(pwd)/test-results/ios}
SCRATCH=${TMPDIR:-/tmp}/sysradio-ios-sim.$$
BUILD=1
[ "${1:-}" = "--no-build" ] && BUILD=0

need() {
  command -v "$1" >/dev/null 2>&1 || {
    echo "ios-sim: missing tool: $1" >&2
    exit 1
  }
}
need xcrun
need pnpm
need node
need curl
mkdir -p "$SHOTS" "$SCRATCH"
STREAM_PID=
LOGSTREAM_PID=
cleanup() {
  [ -n "$STREAM_PID" ] && kill "$STREAM_PID" 2>/dev/null || true
  [ -n "$LOGSTREAM_PID" ] && kill "$LOGSTREAM_PID" 2>/dev/null || true
  rm -rf "$SCRATCH"
}
trap cleanup EXIT INT TERM

fail() {
  echo "ios-sim: FAILED: $1" >&2
  exit 1
}

# wait_for <what> <limit seconds> <command...>: polls once a second, fails after the limit.
wait_for() {
  what=$1
  limit=$2
  shift 2
  waited=0
  until "$@" >/dev/null 2>&1; do
    [ "$waited" -ge "$limit" ] && fail "$what: not within ${limit}s"
    sleep 1
    waited=$((waited + 1))
  done
  echo "ios-sim: $what (after ${waited}s)"
}

stream_bytes() { curl -s --max-time 2 "http://127.0.0.1:$STREAM_PORT/status" | sed -n 's/.*"bytes":\([0-9]*\).*/\1/p'; }
stream_connections() { curl -s --max-time 2 "http://127.0.0.1:$STREAM_PORT/status" | sed -n 's/.*"connections":\([0-9]*\).*/\1/p'; }
stream_up() { [ -n "$(stream_bytes)" ]; }
ui_ready() { grep -q "UI ready" "$STORE_DIR/logs/sysradio.log"; }
bytes_rise() {
  # More than 8 kB in 4 s; the stream delivers 4 kB/s plus a burst at the start.
  b1=$(stream_bytes)
  sleep 4
  b2=$(stream_bytes)
  [ -n "$b1" ] && [ -n "$b2" ] && [ $((b2 - b1)) -gt 8000 ]
}

# The simulator by name; fails with a clear message if no runtime or device is installed.
UDID=$(xcrun simctl list devices available | sed -n "s/^ *$SIM_NAME (\([0-9A-F-]\{36\}\)) .*/\1/p" | head -n 1)
[ -n "$UDID" ] || {
  echo "ios-sim: no available simulator named \"$SIM_NAME\" (see: xcrun simctl list devices available)" >&2
  exit 1
}
echo "ios-sim: simulator $SIM_NAME $UDID"
xcrun simctl boot "$UDID" 2>/dev/null || true
xcrun simctl bootstatus "$UDID" -b >/dev/null

if [ "$BUILD" -eq 1 ]; then
  pnpm tauri ios build --target aarch64-sim --debug
fi

APP=src-tauri/gen/apple/build/arm64-sim/SysRadio.app
[ -d "$APP" ] || {
  echo "ios-sim: SysRadio.app for the simulator not found; run without --no-build" >&2
  exit 1
}
echo "ios-sim: app $APP"

# Show the merged Info.plist keys that matter (Info.ios.plist is merged by tauri).
plutil -extract UIBackgroundModes json -o - "$APP/Info.plist" >"$SCRATCH/bg.json"
plutil -extract NSAppTransportSecurity json -o - "$APP/Info.plist" >"$SCRATCH/ats.json"
grep -q '"audio"' "$SCRATCH/bg.json" || {
  echo "ios-sim: UIBackgroundModes lacks audio in the built Info.plist" >&2
  exit 1
}
grep -q 'NSAllowsLocalNetworking' "$SCRATCH/ats.json" || {
  echo "ios-sim: ATS lacks NSAllowsLocalNetworking in the built Info.plist" >&2
  exit 1
}
if grep -q 'NSAllowsArbitraryLoads' "$SCRATCH/ats.json"; then
  echo "ios-sim: NSAllowsArbitraryLoads must not be set" >&2
  exit 1
fi

xcrun simctl terminate "$UDID" "$APP_ID" 2>/dev/null || true
xcrun simctl install "$UDID" "$APP"

# Preload the store so the screenshot shows something. The store file lives in the app data
# folder. The second favorite carries a stale name and no logo: the app refreshes it from
# radio-browser.info on start, so a correct name and logo prove HTTPS (search path and logo proxy).
DATA=$(xcrun simctl get_app_container "$UDID" "$APP_ID" data)
STORE_DIR="$DATA/Library/Application Support/$APP_ID"
mkdir -p "$STORE_DIR"
cat >"$STORE_DIR/sysradio.json" <<'JSON'
{"library":{"favorites":[{"id":"custom:ios-sim","name":"Simulator FM","url":"http://127.0.0.1:8099/stream","homepage":"","favicon":"","tags":["test"],"country":"Germany","countryCode":"DE","language":"german","codec":"MP3","bitrate":128},{"id":"78012206-1aa1-11e9-a80b-52543be04c81","name":"Stale name","url":"https://mangoradio.stream.laut.fm/mangoradio","homepage":"","favicon":"","tags":[],"country":"Germany","countryCode":"DE","language":"german","codec":"MP3","bitrate":128}],"recent":[]}}
JSON
echo "ios-sim: store preloaded with two favorites (the second is refreshed from the directory over HTTPS)"

# tauri-plugin-log writes the support log into the app data folder; that file is the source.
LOG="$STORE_DIR/logs/sysradio.log"
rm -f "$LOG"
xcrun simctl launch --terminate-running-process "$UDID" "$APP_ID" >/dev/null

waited=0
until grep -q "UI ready" "$LOG" 2>/dev/null; do
  if [ "$waited" -ge "$BOOT_LIMIT" ]; then
    echo "ios-sim: no \"UI ready\" within ${BOOT_LIMIT}s" >&2
    tail -40 "$LOG" >&2
    exit 1
  fi
  sleep 1
  waited=$((waited + 1))
done
echo "ios-sim: UI ready after ${waited}s"

sleep 4 # let the first screen and the logos settle
xcrun simctl io "$UDID" screenshot "$SHOTS/smoke.png" >/dev/null 2>&1
echo "ios-sim: screenshot $SHOTS/smoke.png"

cp "$LOG" "$SHOTS/app.log"

# Restart: the favorites must survive quitting and starting again.
xcrun simctl terminate "$UDID" "$APP_ID"
sleep 2
grep -q "78012206-1aa1-11e9-a80b-52543be04c81" "$STORE_DIR/sysradio.json" || {
  echo "ios-sim: store lost the favorites" >&2
  exit 1
}
rm -f "$LOG"
xcrun simctl launch "$UDID" "$APP_ID" >/dev/null
waited=0
until grep -q "UI ready" "$LOG" 2>/dev/null; do
  if [ "$waited" -ge "$BOOT_LIMIT" ]; then
    echo "ios-sim: no \"UI ready\" after the restart within ${BOOT_LIMIT}s" >&2
    exit 1
  fi
  sleep 1
  waited=$((waited + 1))
done
sleep 4
xcrun simctl io "$UDID" screenshot "$SHOTS/restart.png" >/dev/null 2>&1
echo "ios-sim: screenshot $SHOTS/restart.png"
if grep -E "panicked at|frontend error" "$LOG"; then
  echo "ios-sim: panic or frontend error in the log" >&2
  exit 1
fi

# --- Native playback -------------------------------------------------------------------------
# Test stream on the Mac; the app starts it by itself (favorite plus "resume on start"), no
# tapping needed. Then: bytes rise, the app goes to the background, bytes keep rising.
echo "ios-sim: playback test with the stream on port $STREAM_PORT"
node scripts/test-stream.mjs "$STREAM_PORT" 127.0.0.1 >"$SHOTS/test-stream.log" 2>&1 &
STREAM_PID=$!
wait_for "test stream is up" 10 stream_up

xcrun simctl terminate "$UDID" "$APP_ID" 2>/dev/null || true
node -e '
  const station = (id, name) => ({
    id, name, url: "http://127.0.0.1:" + process.argv[1] + "/stream", homepage: "", favicon: "",
    tags: [], country: "", countryCode: "", language: "", codec: "MP3", bitrate: 32,
  });
  const favorites = [station("smoke:a", "SmokeA"), station("smoke:b", "SmokeB")];
  console.log(JSON.stringify({
    settings: { resumeOnStart: true, lastStationId: "smoke:a", autoUpdate: false },
    library: { favorites, recent: [] },
  }));
' "$STREAM_PORT" >"$STORE_DIR/sysradio.json"

# The native side's own log (status, "now playing set"; never addresses or titles).
xcrun simctl spawn "$UDID" log stream --style compact --level info \
  --predicate 'subsystem == "de.syssteve.sysradio.media"' >"$SHOTS/native.log" 2>&1 &
LOGSTREAM_PID=$!

rm -f "$LOG"
before=$(stream_connections)
xcrun simctl launch "$UDID" "$APP_ID" >/dev/null
wait_for "UI ready" "$BOOT_LIMIT" ui_ready
wait_for "the stream is playing (bytes rise)" 40 bytes_rise
[ "$(stream_connections)" -gt "$before" ] || fail "the test stream saw no new connection"
sleep 6 # the UI shows "connecting" for a moment
xcrun simctl io "$UDID" screenshot "$SHOTS/playing.png" >/dev/null 2>&1
echo "ios-sim: screenshot $SHOTS/playing.png"

# Background: another app takes the screen; the audio must go on.
xcrun simctl launch "$UDID" com.apple.Preferences >/dev/null
sleep 3
xcrun simctl io "$UDID" screenshot "$SHOTS/background.png" >/dev/null 2>&1
echo "ios-sim: screenshot $SHOTS/background.png"
b3=$(stream_bytes)
echo "ios-sim: in the background for ${BG_SECONDS}s ($b3 bytes so far)"
left=$BG_SECONDS
while [ "$left" -gt 0 ]; do
  step=10
  [ "$left" -lt 10 ] && step=$left
  sleep "$step"
  left=$((left - step))
done
b4=$(stream_bytes)
need_bytes=$((BG_SECONDS * 4000 / 2))
[ $((b4 - b3)) -gt "$need_bytes" ] ||
  fail "the stream stopped in the background ($b3 -> $b4 bytes, wanted more than $need_bytes)"
echo "ios-sim: still playing after ${BG_SECONDS}s in the background ($b3 -> $b4 bytes)"

# Back in the foreground: the shell checks the proxy (iOS may take its socket back).
xcrun simctl launch "$UDID" "$APP_ID" >/dev/null
wait_for "proxy check after returning to the foreground" 20 grep -q "proxy check on resume" "$LOG"
wait_for "still playing in the foreground" 40 bytes_rise
xcrun simctl io "$UDID" screenshot "$SHOTS/foreground-again.png" >/dev/null 2>&1
echo "ios-sim: screenshot $SHOTS/foreground-again.png"

# Now-playing data: the native side logs that it set them (artwork no: the test station has no logo).
sleep 2
cp "$LOG" "$SHOTS/app-playback.log"
grep -q "now playing set: artwork no, playing, live" "$SHOTS/native.log" ||
  fail "no now-playing update in $SHOTS/native.log"
grep -q "now playing set" "$SHOTS/native.log" && echo "ios-sim: now-playing updates: $(grep -c "now playing set" "$SHOTS/native.log")"
if grep -E "panicked at|frontend error" "$LOG"; then
  fail "panic or frontend error in the playback log"
fi
echo "ios-sim: ok"
