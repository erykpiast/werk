#!/bin/sh
# 21.3: an unknown card address, and a real card with an extra path part, show the not-found page.
. "$(dirname "$0")/s21_lib.sh"
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/Library/Caches/ms-playwright}"
export BUN_OPTIONS="--tsconfig-override=$here/tsconfig.run.json"
WERK_ROOT="$root" WERK_HERE="$here" WERK_WORK="$WORK" bun "$here/n21_3.ts" 21.3
