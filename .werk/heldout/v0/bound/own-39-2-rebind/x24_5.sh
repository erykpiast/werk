#!/bin/bash
. "$(dirname "$0")/x24_lib.sh"
set -o pipefail
WERK_ROOT="$root" WERK_WORK="$WORK" WERK_EXTRA="$EXTRA" bun "$here/x24.ts" 24.5 2>&1 | grep -v "directory mismatch"
exit ${PIPESTATUS[0]}
