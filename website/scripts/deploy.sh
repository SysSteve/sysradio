#!/bin/sh
# Builds, checks and deploys the website worker. Needs CLOUDFLARE_ACCOUNT_ID in the
# environment and a clean website/ tree; run it with Node >= 22.19.
set -eu

cd "$(dirname "$0")/.."

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "deploy: not inside a git work tree." >&2
  exit 1
fi

if [ -z "${CLOUDFLARE_ACCOUNT_ID:-}" ]; then
  echo "deploy: CLOUDFLARE_ACCOUNT_ID is not set." >&2
  exit 1
fi

# The build inputs outside website/ count as well.
if [ -n "$(git status --porcelain -- . ../brand ../docs/screenshots ../scripts/tokens.mjs)" ]; then
  echo "deploy: website/ or its build inputs have uncommitted changes; commit or stash them first." >&2
  exit 1
fi

# Ignored files in public/ would be uploaded; only the generated ones are expected.
stray="$(git ls-files -oi --exclude-standard -- public | grep -v -e '^public/assets/tokens\.css$' -e '^public/assets/icon\.svg$' -e '^public/assets/img/' || true)"
if [ -n "$stray" ]; then
  echo "deploy: unexpected ignored files in public/ (they would be uploaded):" >&2
  echo "$stray" >&2
  exit 1
fi

if ! node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=19)?0:1)'; then
  echo "deploy: Node >= 22.19 is required (found $(node -p process.versions.node))." >&2
  exit 1
fi

export WRANGLER_SEND_METRICS=false

node scripts/build.mjs &&
  node scripts/check.mjs &&
  node --test "test/*.test.mjs" &&
  node scripts/check-release.mjs &&
  pnpm exec wrangler deploy
