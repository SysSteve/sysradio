#!/bin/sh
# Install SysRadio on a USB-connected iPhone (POSIX sh; macOS only, needs Xcode).
#   sh scripts/ios-device.sh
#
# The team id and the device id come from a private file outside this repository; point
# SYSRADIO_IOS_ENV at it. It contains   SYSRADIO_TEAM_ID=<10 characters>   and   SYSRADIO_DEVICE_UDID=<device id>
# (the device id: Xcode > Window > Devices and Simulators, or `xcrun devicectl list devices`).
#
# The script never uninstalls the app, so the favorites survive an update. The team id is
# passed on the command line only and never written into the Xcode project (a test guards that).
set -eu
cd "$(dirname "$0")/.."

APP_ID=de.syssteve.sysradio
ENV_FILE=${SYSRADIO_IOS_ENV:-}
PROJECT=src-tauri/gen/apple/sysradio.xcodeproj
DERIVED=${TMPDIR:-/tmp}/sysradio-ios-device

[ -n "$ENV_FILE" ] && [ -f "$ENV_FILE" ] || {
  echo "ios-device: set SYSRADIO_IOS_ENV to a file with SYSRADIO_TEAM_ID and SYSRADIO_DEVICE_UDID" >&2
  exit 1
}
# shellcheck disable=SC1090
. "$ENV_FILE"
[ -n "${SYSRADIO_TEAM_ID:-}" ] || {
  echo "ios-device: SYSRADIO_TEAM_ID is empty in $ENV_FILE" >&2
  exit 1
}
[ -n "${SYSRADIO_DEVICE_UDID:-}" ] || {
  echo "ios-device: SYSRADIO_DEVICE_UDID is empty in $ENV_FILE" >&2
  exit 1
}
command -v xcodebuild >/dev/null 2>&1 || {
  echo "ios-device: xcodebuild not found (install Xcode)" >&2
  exit 1
}

# Build the web part and the Rust library for the device through the Xcode script phase.
xcodebuild -project "$PROJECT" -scheme sysradio_iOS -configuration debug \
  -destination "id=$SYSRADIO_DEVICE_UDID" -derivedDataPath "$DERIVED" \
  -allowProvisioningUpdates DEVELOPMENT_TEAM="$SYSRADIO_TEAM_ID" build

APP="$DERIVED/Build/Products/debug-iphoneos/SysRadio.app"
[ -d "$APP" ] || {
  echo "ios-device: build product not found: $APP" >&2
  exit 1
}

xcrun devicectl device install app --device "$SYSRADIO_DEVICE_UDID" "$APP"
xcrun devicectl device process launch --device "$SYSRADIO_DEVICE_UDID" "$APP_ID"
