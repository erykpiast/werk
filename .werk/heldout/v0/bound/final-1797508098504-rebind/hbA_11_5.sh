#!/bin/sh
. "$(dirname "$0")/hbA_lib.sh"
cd "$WORK"
card login what
run show login; before="$OUT"
run remove no-such-card --actor you
[ $RC -ne 0 ] || fail "remove of an unknown id succeeded"
echo "$OUT" | grep -q "no-such-card" || fail "no not-found message for no-such-card"
echo "$OUT" | grep -qi "no node\|not found" || fail "the message does not say not found"
run restore login --actor you
[ $RC -ne 0 ] || fail "restore of a card that is not removed succeeded"
echo "$OUT" | grep -q "#login is in the map" || fail "the refusal does not say login is not removed"
run show login
[ "$OUT" = "$before" ] || fail "login changed"
run removed
echo "$OUT" | grep -q "nothing is removed" || fail "removed lists cards"
echo PASS
