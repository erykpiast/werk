#!/bin/sh
# 27.5: find refuses an id that is not in the map.
. "$(dirname "$0")/t27_lib.sh"
OUT=$(werk find nosuch 2>&1); rc=$?
echo "$OUT"
[ $rc -eq 1 ] || fail "exit $rc, not 1"
has "no node nosuch"
[ "$(echo "$OUT" | grep -c '^#')" -eq 0 ] || fail "a card is listed"
echo ok
