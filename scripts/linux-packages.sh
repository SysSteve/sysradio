#!/bin/sh
# Builds the Linux packages (AppImage, deb, rpm) in Docker and checks that each one installs and
# plays on Ubuntu 22.04, Ubuntu 24.04 and Fedora, by running the Linux smoke test against the
# installed app (scripts/linux-smoke.sh, headless: virtual screen, D-Bus, PulseAudio null sink).
#   sh scripts/linux-packages.sh [build|test|all]    default: all
#   ARCH=amd64 sh scripts/linux-packages.sh         default: the host architecture (emulated
#                                                   amd64 on Apple Silicon is slow: allow an hour)
#   BUNDLES=deb,rpm sh scripts/linux-packages.sh build   only some formats (linuxdeploy, which builds
#                                                   the AppImage, does not run under amd64 emulation)
#   DISTROS="ubuntu:24.04" KINDS="deb" sh scripts/linux-packages.sh test
# Packages land in ~/.cache/sysradio-docker/packages/<arch>/. Build is on Ubuntu 22.04 (glibc
# 2.35), like the release workflow, so the packages also run on newer systems.
set -eu
cd "$(dirname "$0")/.."
WHAT=${1:-all}
case "$(uname -m)" in arm64 | aarch64) HOST=arm64 ;; *) HOST=amd64 ;; esac
ARCH=${ARCH:-$HOST}
DISTROS=${DISTROS:-"ubuntu:22.04 ubuntu:24.04 fedora:45"}
CACHE="$HOME/.cache/sysradio-docker"
OUT="$CACHE/packages/$ARCH"
mkdir -p "$OUT" "$CACHE/pkg-$ARCH"

build() {
  docker build -q --platform "linux/$ARCH" -t "sysradio-pkg-$ARCH" -f scripts/linux-packages.Dockerfile scripts >/dev/null
  rm -f "$OUT"/*.AppImage "$OUT"/*.deb "$OUT"/*.rpm
  # Work on a copy of the sources (the host's node_modules are for another OS); caches survive.
  docker run --rm --init --platform "linux/$ARCH" \
    -e HOME=/cache/home -e CARGO_HOME=/cache/cargo -e CARGO_TARGET_DIR=/cache/target \
    -e npm_config_store_dir=/cache/pnpm -e BUNDLES="${BUNDLES:+--bundles $BUNDLES}" -e APPIMAGE_EXTRACT_AND_RUN=1 -e NO_STRIP=1 \
    -v "$CACHE/pkg-$ARCH:/cache" -v "$PWD:/src:ro" -v "$OUT:/out" \
    "sysradio-pkg-$ARCH" sh -c '
      set -eu
      mkdir -p /build && cd /build
      tar -C /src --exclude=./node_modules --exclude=./src-tauri/target --exclude=./dist \
        --exclude=./test-results --exclude=./.git -cf - . | tar -xf -
      npm install -g pnpm@12.11.2 >/dev/null
      pnpm install --frozen-lockfile >/dev/null
      pnpm tauri build $BUNDLES --config "{\"bundle\":{\"createUpdaterArtifacts\":false}}"
      for f in /cache/target/release/bundle/*/*.AppImage /cache/target/release/bundle/*/*.deb \
        /cache/target/release/bundle/*/*.rpm; do [ -f "$f" ] && cp "$f" /out/; done
      ls -l /out'
}

# Packages and tools the smoke test needs in a fresh system, per distribution family.
# The AppImage leaves the base desktop libraries (X11, Mesa, fonts, harfbuzz) to the system, as every
# AppImage does; a real desktop has them, a bare container needs them added (not for deb and rpm,
# whose dependencies pull them in, so that these tests also check the dependency lists).
prepare() { # $1 = image, $2 = package kind
  base=""
  if [ "$2" = appimage ]; then
    case "$1" in
      fedora:*) base="libX11 libxcb libwayland-client mesa-libgbm libdrm fribidi harfbuzz mesa-libGL mesa-libEGL mesa-libGLES fontconfig shared-mime-info gdk-pixbuf2 librsvg2 adwaita-icon-theme" ;;
      *) base="libx11-6 libxcb1 libwayland-client0 libgbm1 libdrm2 libfribidi0 libharfbuzz0b libgl1 libegl1 libgles2 libfontconfig1 shared-mime-info libgdk-pixbuf2.0-0 librsvg2-common adwaita-icon-theme" ;;
    esac
  fi
  case "$1" in
    fedora:*)
      printf '%s' "dnf -y -q install xorg-x11-server-Xvfb dbus-daemon dbus-tools pulseaudio pulseaudio-utils curl xz procps-ng shadow-utils util-linux $base >/dev/null"
      ;;
    *)
      printf '%s' "apt-get update -qq >/dev/null && apt-get install -y -qq --no-install-recommends xvfb xauth dbus dbus-x11 pulseaudio pulseaudio-utils curl xz-utils procps ca-certificates $base >/dev/null"
      ;;
  esac
}

install_cmd() { # $1 = image, $2 = kind
  case "$2" in
    deb) printf 'DEBIAN_FRONTEND=noninteractive apt-get install -y -qq /pkg/*.deb' ;;
    rpm) printf 'dnf -y -q install /pkg/*.rpm' ;;
    appimage) printf 'cp /pkg/*.AppImage /usr/local/bin/sysradio.AppImage && chmod +x /usr/local/bin/sysradio.AppImage' ;;
  esac
}

# The distributions ship Node versions from 12 to 24; the test stream needs a current one.
NODE_VERSION=22.23.4
node_cmd() {
  printf '%s' "curl -fsSL https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-linux-\$(uname -m | sed 's/x86_64/x64/;s/aarch64/arm64/').tar.xz | tar -xJ -C /usr/local --strip-components=1"
}

# Starts the smoke test as an unprivileged user (PulseAudio refuses to run as root).
smoke() { # $1 = image, $2 = kind
  image=$1
  kind=$2
  case "$kind" in
    appimage) run="APPIMAGE_EXTRACT_AND_RUN=1 SMOKE_BIN=/usr/local/bin/sysradio.AppImage" ;;
    *) run="SMOKE_BIN=/usr/bin/sysradio" ;;
  esac
  case "$kind-$image" in
    deb-fedora:* | rpm-ubuntu:*) return 0 ;;
  esac
  [ "$kind" = deb ] && ls "$OUT"/*.deb >/dev/null 2>&1 || [ "$kind" != deb ]
  printf '=== %s on %s (%s)\n' "$kind" "$image" "$ARCH"
  docker run --rm --init --platform "linux/$ARCH" -v "$OUT:/pkg:ro" -v "$PWD:/work:ro" -w /work "$image" sh -c "
    set -eu
    $(prepare "$image" "$kind")
    $(install_cmd "$image" "$kind")
    $(node_cmd)
    useradd -m smoke
    if [ '$kind' = deb ]; then dpkg -L sys-radio | grep -E 'hicolor|\.desktop\$' || true; fi
    if [ '$kind' = rpm ]; then rpm -ql SysRadio | grep -E 'hicolor|\.desktop\$' || true; fi
    chmod 755 /work 2>/dev/null || true
    exec runuser -u smoke -- env HOME=/home/smoke $run WEBKIT_DISABLE_COMPOSITING_MODE=1 sh scripts/linux-smoke.sh --container
  "
}

test_all() {
  FAILS=""
  for image in $DISTROS; do
    for kind in ${KINDS:-appimage deb rpm}; do
      case "$kind-$image" in
        deb-fedora:* | rpm-ubuntu:*) continue ;;
      esac
      if smoke "$image" "$kind"; then echo "RESULT PASS $kind $image"; else
        echo "RESULT FAIL $kind $image"
        FAILS="$FAILS $kind@$image"
      fi
    done
  done
  [ -z "$FAILS" ] || {
    echo "Failed:$FAILS"
    exit 1
  }
  echo 'All Linux package checks passed.'
}

case "$WHAT" in
  build) build ;;
  test) test_all ;;
  all) build && test_all ;;
  *) echo "usage: $0 [build|test|all]" >&2; exit 2 ;;
esac
