#!/bin/sh
# usage: hbE_run.sh <step id>
. "$(dirname "$0")/hb_lib.sh"
# Vite refuses a build while another build of the same project holds its command lock (other checks run at the same time): the build is started again until the lock is free.
n=0
until build_client >"$DIST/try.log" 2>&1; do
  grep -q "bypass-lock" "$DIST/try.log" || { cat "$DIST/try.log"; echo "FAIL: client build failed"; exit 1; }
  n=$((n + 1)); [ $n -gt 120 ] && { cat "$DIST/try.log"; echo "FAIL: client build lock never freed"; exit 1; }
  sleep 1
done
WERK_ROOT="$ROOT" WERK_HERE="$HERE" WERK_WORK="$WORK" WERK_DIST="$DIST/client" bun "$HERE/hbE.ts" "$1"
