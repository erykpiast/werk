#!/bin/sh
. "$(dirname "$0")/k08_lib.sh"
plan werk/04 "Fourth"
before=$(cat "$BOARD")
out=$(werk ticket teleport werk/04 2>&1); rc=$?
echo "$out"
[ $rc -ne 0 ] || fail "exit 0"
echo "$out" | grep -q 'teleport' || fail "unknown subverb not named"
for s in list move archive restore; do echo "$out" | grep -q "$s" || fail "usage lacks $s"; done
[ "$before" = "$(cat "$BOARD")" ] || fail "board log changed"
exit 0
