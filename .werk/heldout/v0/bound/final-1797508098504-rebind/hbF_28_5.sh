#!/bin/sh
. "$(dirname "$0")/hbF_lib.sh"
. "$HERE/hbF_map.sh"
cd "$WORK"
mk i "The invoice shows the seat count" what
cd "$ROOT"
runF hbF_28.ts 28.5
