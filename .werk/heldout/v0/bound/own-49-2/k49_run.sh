#!/bin/sh
# Runs one scenario of k49.ts against a copy of the base project (v0/49 steps).
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
: "${WERK_BASE:?WERK_BASE is not set}"
cd "$root"
WERK_ROOT="$root" BUN_OPTIONS="--tsconfig-override=$here/m25_tsconfig.json" bun "$here/k49.ts" "$1"
