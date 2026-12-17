#!/bin/sh
# 17.3: place puts the free tickets in ready and the one with a waiting blocker in blocked.
. "$(dirname "$0")/u_lib.sh"
decided_card checkout
ticket 01 "First" "" 1
ticket 02 "Second" "1" 2
ticket 03 "Third" "" 3
spec
w ticket check "$TICKETS" --cards checkout --spec "$SPEC"
[ "$RC" -eq 0 ] || fail "the set does not pass its own checks"
ok ticket place checkout
ok ticket list
echo "$OUT" | grep -E '^ready' >/dev/null || fail "no ready column"
echo "$OUT" | grep -E '^blocked' >/dev/null || fail "no blocked column"
col() { echo "$OUT" | awk -v t="$1" '/^[a-z]+ \(/ {c=$1} $1==t {print c; exit}'; }
[ "$(col checkout/01)" = ready ] || fail "checkout/01 is in '$(col checkout/01)'"
[ "$(col checkout/02)" = blocked ] || fail "checkout/02 is in '$(col checkout/02)'"
[ "$(col checkout/03)" = ready ] || fail "checkout/03 is in '$(col checkout/03)'"
echo ok
