#!/bin/sh
# Runs the Playwright tests in Microsoft's Playwright image, so no Chrome is needed on the
# machine and results match on Windows, Linux and macOS. Extra arguments go to Playwright.
#   sh scripts/e2e-docker.sh [e2e/some.spec.ts]
# SHOWCASE_FILE=<set.json> (store images with another station set, see e2e/showcase.ts) may lie
# outside the repo: it is mounted read-only into the container.
#
# The built UI (dist/) comes from the host, but node_modules must match the container's OS:
# it lives in a named Docker volume (installed from the lockfile, reinstalled only when the
# lockfile changes), so the host's node_modules is never touched. Reset with:
#   docker volume rm sysradio-e2e-modules sysradio-e2e-cache
set -eu
SHOWCASE=""
if [ -n "${SHOWCASE_FILE:-}" ]; then
  [ -f "$SHOWCASE_FILE" ] || { echo "SHOWCASE_FILE not found: $SHOWCASE_FILE" >&2; exit 1; }
  SHOWCASE="$(cd "$(dirname "$SHOWCASE_FILE")" && pwd)/$(basename "$SHOWCASE_FILE"):/showcase.json:ro"
fi
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('@playwright/test/package.json').version")
PNPM=$(node -p "require('./package.json').packageManager.replace(/^pnpm@/, '')")
IMAGE="mcr.microsoft.com/playwright:v$VERSION-noble"
MODULES=sysradio-e2e-modules # node_modules for Linux
CACHE=sysradio-e2e-cache     # pnpm itself and its package store
UIDGID="$(id -u):$(id -g)"

pnpm build

# New volumes belong to root; hand them to the current user once.
docker run --rm --user root -v "$MODULES:/modules" -v "$CACHE:/cache" "$IMAGE" \
  chown "$UIDGID" /modules /cache

# Same user, same mounts for the install and the test run.
run() {
  docker run --rm --init --user "$UIDGID" -e HOME=/tmp -e CI=1 \
    -v "$PWD:/work" -v "$MODULES:/work/node_modules" -v "$CACHE:/cache" -w /work \
    ${SHOWCASE:+-v "$SHOWCASE"} "$IMAGE" "$@"
}

# Marker: lockfile, pnpm and Playwright (image) versions; any change reinstalls.
STAMP="$(cksum < pnpm-lock.yaml) pnpm@$PNPM pw@$VERSION"
if [ "$(run sh -c 'cat node_modules/.e2e-stamp 2>/dev/null || true')" != "$STAMP" ]; then
  echo "Installing Linux node_modules into volume $MODULES ..."
  run sh -c "
    set -eu
    [ -x /cache/pnpm/node_modules/.bin/pnpm ] && [ \"\$(/cache/pnpm/node_modules/.bin/pnpm --version)\" = '$PNPM' ] ||
      npm install --prefix /cache/pnpm --no-audit --no-fund pnpm@$PNPM
    /cache/pnpm/node_modules/.bin/pnpm install --frozen-lockfile --store-dir /cache/store
    printf '%s' '$STAMP' > node_modules/.e2e-stamp
  "
fi

run env SCREENS="${SCREENS:-}" SHOWCASE_FILE="${SHOWCASE:+/showcase.json}" npx playwright test "$@"
