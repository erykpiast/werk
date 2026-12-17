#!/bin/sh
# 17.5: a second place rewrites a ready ticket's title and keeps columns; an archived ticket is not placed again and its number still counts.
. "$(dirname "$0")/u_lib.sh"
decided_card checkout
ticket 01 "First" "" 1
ticket 02 "Second" "1" 2
ticket 03 "Third" "" 3
spec
ok ticket place checkout
ok ticket archive checkout/03 --reason "not needed"
ticket 01 "Renamed first" "" 1
# the archived ticket's file now holds text that would fail its checks: it must not be placed again
echo "broken text" > "$TICKETS/03-t.md"
w ticket place checkout
echo "$OUT" | grep -F '03-t.md' && fail "the archived ticket file is checked again"
ok ticket list
col() { echo "$OUT" | awk -v t="$1" '/^[a-z]+ \(/ {c=$1} $1==t {print c; exit}'; }
[ "$(col checkout/01)" = ready ] || fail "checkout/01 is in '$(col checkout/01)'"
echo "$OUT" | grep -F 'checkout/01' | grep -F 'Renamed first' >/dev/null || fail "new title missing"
[ "$(col checkout/02)" = blocked ] || fail "checkout/02 is in '$(col checkout/02)'"
[ "$(col checkout/03)" = archived ] || fail "checkout/03 is in '$(col checkout/03)'"
# the number of the archived ticket is a known blocker: ticket 02 now waits on 3
ticket 02 "Second" "3" 2
w ticket place checkout
echo "$OUT" | grep -F 'blocked-by' && fail "blocker 3 reads as unknown after archive"
echo ok
