#!/bin/sh
# 17.2: a good folder without --spec says the stories check is skipped, shows zero failures, exits 0.
. "$(dirname "$0")/u_lib.sh"
decided_card checkout
ticket 01 "First" "" 1
ticket 02 "Second" "" 2
ticket 03 "Third" "" 3
w ticket check "$TICKETS" --cards checkout
[ "$RC" -eq 0 ] || fail "exit $RC, want 0"
echo "$OUT" | grep -iE 'stor' | grep -iE 'skip' >/dev/null || fail "no stories-skipped message"
echo "$OUT" | grep -E "^ticket check: .*3 tickets pass" >/dev/null || fail "no count line"
echo "$OUT" | grep -E "^ticket check: " | grep -E "[1-9][0-9]* failure" && fail "failures reported"
echo ok
