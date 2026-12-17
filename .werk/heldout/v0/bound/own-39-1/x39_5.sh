#!/bin/sh
. "$(dirname "$0")/x39_lib.sh"
# The cap of a real run, then the loop verdict and the stretches on a fast clock.
runx39 39.5 || exit 1
BUN_OPTIONS="--tsconfig-override=$here/m25_tsconfig.json" bun "$here/w39_5.ts"
