#!/bin/sh
# Runs one held-out step of v0/31 (the chat header) in a real browser on a copy of the base project.
# The client is built into a scratch folder first, because the checkout's node_modules can lack the client's packages.
# Usage: sh .werk-heldout/q31_run.sh <step id, such as 30.1>
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
: "${WERK_BASE:?WERK_BASE is not set}"
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/Library/Caches/ms-playwright}"
DIST=$(mktemp -d)
trap 'rm -rf "$DIST"' EXIT
(cd "$here" && WERK_HELDOUT_DIST="$DIST/client" "$root/node_modules/.bin/vite" build --config q31_vite.config.ts >"$DIST/build.log" 2>&1) \
  || { cat "$DIST/build.log"; echo "FAIL: client build failed"; exit 1; }
cd "$root" || exit 1
WERK_ROOT="$root" WERK_DIST="$DIST/client" "$root/node_modules/.bin/playwright" test -c "$here/q31.config.ts" -g "$(printf '%s' "$1" | sed 's/\./\\./g') "
