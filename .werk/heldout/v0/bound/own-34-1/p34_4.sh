#!/bin/sh
. "$(dirname "$0")/m25_lib.sh"
WERK_ROOT="$root" BUN_OPTIONS="--tsconfig-override=$here/m25_tsconfig.json" bun "$here/p34.ts" 34.4
