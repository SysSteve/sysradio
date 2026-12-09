#!/bin/sh
# Linux smoke test: starts the real SysRadio (debug build, bundled UI) in a container with a
# virtual screen, a D-Bus session and a PulseAudio null sink, lets it play the local test stream
# and checks what a desktop would see: the UI came up, audio flows, the mixer shows "SysRadio",
# the media session (MPRIS) reports the title and PlayPause stops the stream.
#   sh scripts/linux-smoke.sh
# Prints PASS or FAIL per check; the exit code is not 0 if any check failed.
# Uses the image architecture of the host (arm64 on Apple Silicon).
set -eu

PORT=8765
STATUS="http://127.0.0.1:$PORT/status"
# SMOKE_BIN runs an installed package instead (scripts/linux-packages.sh).
BIN=${SMOKE_BIN:-/cache/target/debug/sysradio}
LIMIT=30 # seconds per check

# --- host: build everything and run this script again inside the container ---------------------
if [ "${1:-}" = "" ]; then
  cd "$(dirname "$0")/.."
  CACHE="$HOME/.cache/sysradio-docker"
  mkdir -p "$CACHE/cargo" "$CACHE/target" "$CACHE/home" test-results
  docker build -q -t sysradio-rust -f scripts/rust.Dockerfile scripts >/dev/null
  docker build -q -t sysradio-app -f scripts/app-docker.Dockerfile scripts >/dev/null
  pnpm build >/dev/null
  exec docker run --rm --init \
    --user "$(id -u):$(id -g)" -e HOME=/cache/home \
    -e CARGO_HOME=/cache/cargo -e CARGO_TARGET_DIR=/cache/target \
    -e WEBKIT_DISABLE_COMPOSITING_MODE=1 -e RUST_BACKTRACE=1 \
    -v "$CACHE:/cache" -v "$PWD:/work" -w /work/src-tauri \
    sysradio-app sh -c '
      cargo build --features tauri/custom-protocol 2>&1 | tail -2 &&
      cd /work && exec sh scripts/linux-smoke.sh --container'
fi

# --- container: virtual screen, then a private D-Bus session -----------------------------------
if [ "$1" = "--container" ]; then
  RUN=$(mktemp -d)
  chmod 700 "$RUN"
  export XDG_RUNTIME_DIR="$RUN"
  export DISPLAY=:99
  # A bare container user has no passwd entry, and the D-Bus daemon and PulseAudio insist on one.
  if ! getent passwd "$(id -u)" >/dev/null; then
    echo "smoke:x:$(id -u):$(id -g):smoke:$HOME:/bin/sh" >"$RUN/passwd"
    echo "smoke:x:$(id -g):" >"$RUN/group"
    export NSS_WRAPPER_PASSWD="$RUN/passwd" NSS_WRAPPER_GROUP="$RUN/group"
    LD_PRELOAD=$(find /usr/lib -name libnss_wrapper.so | head -1)
    export LD_PRELOAD
  fi
  Xvfb :99 -screen 0 1280x800x24 >"$RUN/xvfb.log" 2>&1 &
  XVFB=$!
  trap 'kill $XVFB 2>/dev/null || true' EXIT
  sleep 1
  dbus-run-session -- sh scripts/linux-smoke.sh --session
  exit $?
fi

# --- session: audio, stream, app, checks -------------------------------------------------------
OUT=$(mktemp -d)
FAILED=0
PIDS=""

cleanup() {
  for pid in $PIDS; do kill "$pid" 2>/dev/null || true; done
}
trap cleanup EXIT

pass() { printf 'PASS  %s\n' "$1"; }
fail() {
  printf 'FAIL  %s\n' "$1"
  FAILED=1
}

# Runs "$@" every second until it succeeds or LIMIT seconds have passed.
wait_for() {
  n=0
  while [ "$n" -lt "$LIMIT" ]; do
    if "$@" >/dev/null 2>&1; then return 0; fi
    n=$((n + 1))
    sleep 1
  done
  return 1
}

bytes() { curl -s --max-time 2 "$STATUS" | sed 's/.*"bytes":\([0-9]*\).*/\1/'; }
ui_ready() { grep -q 'UI ready' "$OUT/app.log"; }
streaming() { [ "$(bytes)" -gt 0 ]; }
mixer_names_app() { pactl list sink-inputs | grep -q 'application.name = "SysRadio"'; }
mpris_names() {
  dbus-send --session --print-reply --dest=org.freedesktop.DBus /org/freedesktop/DBus \
    org.freedesktop.DBus.ListNames | sed -n 's/.*string "\(org\.mpris\.MediaPlayer2\.[^"]*\)".*/\1/p'
}
# The first MPRIS player on the bus (WebKitGTK offers one itself, under a generic name).
mpris_name() { mpris_names | head -1; }
mpris_get() {
  dbus-send --session --print-reply --dest="$1" /org/mpris/MediaPlayer2 \
    org.freedesktop.DBus.Properties.Get string:org.mpris.MediaPlayer2.Player "string:$2"
}
mpris_playing() { mpris_get "$(mpris_name)" PlaybackStatus | grep -q '"Playing"'; }

# A PulseAudio server with one null sink: audio goes nowhere, but sink inputs are real.
pulseaudio --daemonize=yes --exit-idle-time=-1 -n \
  -L "module-native-protocol-unix" -L "module-null-sink sink_name=smoke" \
  --log-target=file:"$OUT/pulse.log"
wait_for pactl info || { fail "PulseAudio did not start"; exit 1; }
pactl set-default-sink smoke

node scripts/test-stream.mjs "$PORT" >"$OUT/stream.log" 2>&1 &
PIDS="$PIDS $!"
wait_for curl -s --max-time 2 "$STATUS" || {
  fail "test stream did not start"
  cat "$OUT/stream.log"
  exit 1
}

# The app reads its favourites and "resume on start" from its normal store file; seeding it is
# the same thing a user's earlier session leaves behind.
DATA="$HOME/.local/share/de.syssteve.sysradio"
rm -rf "$DATA"
mkdir -p "$DATA"
cat >"$DATA/sysradio.json" <<JSON
{
  "settings": { "resumeOnStart": true, "lastStationId": "custom:smoke", "volume": 0.5 },
  "library": {
    "favorites": [
      { "id": "custom:smoke", "name": "Smoke Test Radio", "url": "http://127.0.0.1:$PORT/stream",
        "homepage": "", "favicon": "", "tags": [], "country": "", "countryCode": "",
        "language": "", "codec": "MP3", "bitrate": 32 }
    ],
    "recent": []
  }
}
JSON

"$BIN" >"$OUT/app.log" 2>&1 &
APP=$!
PIDS="$PIDS $APP"

if wait_for ui_ready; then pass "UI ready in the log"; else fail "UI ready in the log"; fi

if wait_for streaming; then
  b1=$(bytes)
  sleep 3
  b2=$(bytes)
  if [ "$b2" -gt "$b1" ]; then pass "test stream byte counter rises ($b1 -> $b2)"; else fail "test stream byte counter rises ($b1 -> $b2)"; fi
else
  fail "test stream byte counter rises (no connection)"
fi

if wait_for mixer_names_app; then pass "mixer lists SysRadio"; else
  fail "mixer lists SysRadio"
  pactl list sink-inputs | grep -E 'application\.(name|icon_name)' || true
fi

# Media controls (MPRIS). WebKitGTK 2.50 publishes a player of its own, but without a title
# (checked 2026-12-09: the Metadata stays empty although the page sets navigator.mediaSession,
# also with a finite stream, artwork, or the MediaSession feature switched off); 2.52 and later
# publish none. From 2.52 on SysRadio offers the player itself (src-tauri/src/linux.rs), and the
# app log says so. Then the check is strict: exactly one player, named SysRadio, with the title.
mpris_prop() { # $1 = bus name, $2 = interface, $3 = property
  dbus-send --session --print-reply --dest="$1" /org/mpris/MediaPlayer2 \
    org.freedesktop.DBus.Properties.Get "string:$2" "string:$3"
}
mpris_title() { mpris_get "$(mpris_name)" Metadata | tr -s ' \n' ' ' | grep -q 'Test Title'; }
have_player() { [ -n "$(mpris_name)" ]; }
stopped() {
  a=$(bytes)
  sleep 2
  [ "$(bytes)" = "$a" ]
}

if grep -q 'native media controls: true' "$OUT/app.log"; then
  if wait_for have_player; then
    count=$(mpris_names | wc -l | tr -d ' ')
    if [ "$count" = 1 ]; then pass "exactly one MPRIS player"; else fail "exactly one MPRIS player (found $count)"; fi
    if mpris_prop "$(mpris_name)" org.mpris.MediaPlayer2 Identity | grep -q '"SysRadio"'; then
      pass "MPRIS identity is SysRadio"
    else
      fail "MPRIS identity is SysRadio"
    fi
    if wait_for mpris_playing; then pass "MPRIS player reports Playing"; else fail "MPRIS player reports Playing"; fi
    if wait_for mpris_title; then pass "MPRIS reports the title"; else
      fail "MPRIS reports the title"
      mpris_get "$(mpris_name)" Metadata || true
    fi
  else
    fail "SysRadio's MPRIS player is on the bus"
  fi
else
  wait_for have_player || true
  if have_player; then
    if wait_for mpris_playing; then pass "MPRIS player reports Playing (WebKitGTK's own player)"; else fail "MPRIS player reports Playing"; fi
    printf 'INFO  MPRIS title not checked: the player of WebKitGTK 2.50 has no Metadata (see above)\n'
  else
    fail "an MPRIS player is on the bus"
  fi
fi

NAME=$(mpris_name || true)
if [ -n "$NAME" ] &&
  dbus-send --session --print-reply --dest="$NAME" /org/mpris/MediaPlayer2 \
    org.mpris.MediaPlayer2.Player.PlayPause >/dev/null 2>&1; then
  if wait_for stopped; then pass "PlayPause stops the stream"; else fail "PlayPause stops the stream"; fi
else
  fail "PlayPause stops the stream (no MPRIS player to call)"
fi

if [ "$FAILED" -ne 0 ]; then
  echo '--- app log (tail) ---'
  tail -n 60 "$OUT/app.log"
  exit 1
fi
echo 'Linux smoke test passed.'
