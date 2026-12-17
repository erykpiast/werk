#!/bin/sh
# 17.4: a ticket with no criterion stays off the board; a missing blocker blocks its ticket with the blocked_by check as reason.
. "$(dirname "$0")/u_lib.sh"
decided_card checkout
ticket 01 "First" "" 1 no-criterion
ticket 02 "Second" "" 2
ticket 03 "Third" "9" 3
spec
w ticket place checkout
[ "$RC" -eq 1 ] || fail "place exit $RC, want 1"
echo "$OUT" | grep -E '^01-t.md' >/dev/null || fail "no failure line for ticket 01"
ok ticket list
echo "$OUT" | grep -F 'checkout/01' && fail "checkout/01 is on the board"
col() { echo "$OUT" | awk -v t="$1" '/^[a-z]+ \(/ {c=$1} $1==t {print c; exit}'; }
[ "$(col checkout/02)" = ready ] || fail "checkout/02 is in '$(col checkout/02)'"
[ "$(col checkout/03)" = blocked ] || fail "checkout/03 is in '$(col checkout/03)'"
echo "$OUT" | grep -F 'checkout/03' | grep -F 'blocked-by' >/dev/null || fail "the blocked_by check is not the reason"
echo ok
