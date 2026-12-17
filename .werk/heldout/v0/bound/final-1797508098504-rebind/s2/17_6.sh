#!/bin/sh
. "$(dirname "$0")/board_lib.sh"
newproj p; cd "$SCRATCH/p"
[ ! -e nowhere ] || fail "seed"
w ticket check nowhere
[ "$RC" -eq 2 ] || fail "exit $RC, wanted 2"
printf '%s\n' "$OUT" | grep -qiE "no folder|cannot|could not" || fail "no cannot-read message"
echo PASS
