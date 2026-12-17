#!/bin/sh
# Runs one scenario of h48.ts from the checkout root, on a copy of the base project.
# Usage: sh .werk-heldout/h48_run.sh <scenario>
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
: "${WERK_BASE:?WERK_BASE is not set}"
cd "$root" || exit 1
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/Library/Caches/ms-playwright}"
WERK_ROOT="$root" BUN_OPTIONS="--tsconfig-override=$here/m25_tsconfig.json" bun "$here/h48.ts" "$1"
