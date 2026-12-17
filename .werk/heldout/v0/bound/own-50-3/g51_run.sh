#!/bin/sh
# Runs one scenario of g51.ts from the checkout root, on a copy of the base project.
# Usage: sh .werk-heldout/g51_run.sh <scenario>
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
: "${WERK_BASE:?WERK_BASE is not set}"
cd "$root" || exit 1
WERK_ROOT="$root" BUN_OPTIONS="--tsconfig-override=$here/m25_tsconfig.json" bun "$here/g51.ts" "$1"
