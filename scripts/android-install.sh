#!/bin/sh
# Installs a SysRadio APK on a real Android phone or Fire TV with adb (POSIX sh; macOS, Linux, WSL).
#   sh scripts/android-install.sh [--connect <ip>[:port]] [path/to/app.apk]
#
# - Without an APK argument the newest SysRadio_*android-universal.apk in the current directory or
#   ~/Downloads is used, else the local release build under src-tauri/gen/android.
# - --connect first runs `adb connect` (Fire TV and wireless debugging use <ip>:5555 or the port the
#   device shows).
# - Updates with `adb install -r`, so the favourites stay. The script never uninstalls anything.
# - With several devices attached, choose one with ANDROID_SERIAL.
set -eu
cd "$(dirname "$0")/.."

APP_ID=de.syssteve.sysradio
CONNECT=""
APK=""

die() {
  echo "error: $1" >&2
  exit 1
}

while [ $# -gt 0 ]; do
  case "$1" in
    --connect)
      [ $# -ge 2 ] || die "--connect needs an address, e.g. 192.168.1.50:5555"
      CONNECT=$2
      shift 2
      ;;
    -h | --help)
      sed -n '2,10p' "$0"
      exit 0
      ;;
    -*) die "unknown option: $1" ;;
    *)
      [ -z "$APK" ] || die "only one APK can be installed at a time"
      APK=$1
      shift
      ;;
  esac
done

command -v adb >/dev/null 2>&1 || die "adb not found. Install the Android platform-tools (https://developer.android.com/tools/releases/platform-tools) and put them on the PATH."

if [ -z "$APK" ]; then
  for dir in "$PWD" "$HOME/Downloads"; do
    # shellcheck disable=SC2012
    found=$(ls -t "$dir"/SysRadio_*android-universal.apk 2>/dev/null | head -n 1 || true)
    if [ -n "$found" ]; then
      APK=$found
      break
    fi
  done
fi
if [ -z "$APK" ]; then
  for found in src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release*.apk; do
    [ -f "$found" ] && APK=$found
  done
fi
[ -n "$APK" ] && [ -f "$APK" ] || die "no APK found. Pass the path, or build one with: pnpm tauri android build --apk --target aarch64 armv7"
case "$APK" in
  *unsigned*) die "$APK is unsigned and cannot be installed. Build with a release keystore (keystore.properties or the ANDROID_KEY_* variables, see app/build.gradle.kts)." ;;
esac

if [ -n "$CONNECT" ]; then
  out=$(adb connect "$CONNECT" 2>&1 || true)
  echo "$out"
  case "$out" in
    *"connected to"* | *"already connected"*) ;;
    *) die "could not connect to $CONNECT. Check the IP address, that ADB debugging is on and that both devices share the network." ;;
  esac
fi

# `adb devices` lists "serial<TAB>state"; only state "device" is usable.
devices=$(adb devices | awk 'NR > 1 && $2 == "device" { print $1 }')
unauthorized=$(adb devices | awk 'NR > 1 && $2 == "unauthorized" { print $1 }')
count=$(printf '%s\n' "$devices" | grep -c . || true)
if [ "$count" -eq 0 ]; then
  if [ -n "$unauthorized" ]; then
    die "device $unauthorized is not authorised. Confirm the 'Allow USB debugging' prompt on the device and run the script again."
  fi
  die "no device connected. Plug it in via USB with USB debugging on, or use: sh scripts/android-install.sh --connect <ip>:5555"
fi
if [ "$count" -gt 1 ] && [ -z "${ANDROID_SERIAL:-}" ]; then
  echo "several devices attached:" >&2
  printf '  %s\n' $devices >&2
  die "choose one with ANDROID_SERIAL=<serial>"
fi

prop() { adb shell getprop "$1" | tr -d '\r'; }
echo "Device:  $(prop ro.product.manufacturer) $(prop ro.product.model)"
echo "Android: $(prop ro.build.version.release) (API $(prop ro.build.version.sdk))"
echo "ABI:     $(prop ro.product.cpu.abilist)"
echo "APK:     $APK ($(wc -c <"$APK" | tr -d ' ') bytes)"

log=$(mktemp)
trap 'rm -f "$log"' EXIT
if ! adb install -r "$APK" >"$log" 2>&1; then
  cat "$log" >&2
  if grep -q "INSTALL_FAILED_UPDATE_INCOMPATIBLE" "$log"; then
    echo >&2
    echo "The installed SysRadio is signed with a different key (for example a debug build)." >&2
    echo "Android only updates an app signed with the same key. To switch, remove the old app yourself" >&2
    echo "(this deletes its favourites): adb uninstall $APP_ID. This script never does that." >&2
  elif grep -q "INSTALL_FAILED_VERSION_DOWNGRADE" "$log"; then
    echo >&2
    echo "The installed SysRadio is newer than this APK; Android refuses a downgrade." >&2
  elif grep -q "INSTALL_FAILED_NO_MATCHING_ABIS" "$log"; then
    echo >&2
    echo "This APK has no native code for the device's CPU (see ABI above)." >&2
  fi
  exit 1
fi
cat "$log"

echo "Installed. Starting SysRadio ..."
started=$(adb shell am start -n "$APP_ID/.MainActivity" 2>&1 | tr -d '\r') || true
case "$started" in
  *Error* | *Exception*) die "installed, but the app could not be started ($started); open it from the launcher" ;;
esac
echo "Done."
