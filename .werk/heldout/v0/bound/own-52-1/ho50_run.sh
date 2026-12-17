#!/bin/sh
# Runs one scenario of ho50.ts against a copy of the base project, with this checkout's own command line.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
: "${WERK_BASE:?WERK_BASE is not set}"
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/Library/Caches/ms-playwright}"
cd "$root" && WERK_ROOT="$root" BUN_OPTIONS="--tsconfig-override=$here/m25_tsconfig.json" bun "$here/ho50.ts" "$@"
