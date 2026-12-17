#!/bin/sh
# 17.1: one bad ticket is one failure line, a count line, exit 1; a missing spec file exits 2 with no pass count.
. "$(dirname "$0")/u_lib.sh"
decided_card checkout
ticket 01 "First" "" 1
ticket 02 "Second" "" 2 no-criterion
ticket 03 "Third" "" 3
w ticket check "$TICKETS" --cards checkout
[ "$RC" -eq 1 ] || fail "exit $RC, want 1"
echo "$OUT" | grep -c '^02-t.md' | grep -qx 1 || fail "want exactly one line that starts with 02-t.md"
echo "$OUT" | grep -E '^0[13]-t.md' && fail "failure line for a good ticket"
n=$(echo "$OUT" | grep -n '^02-t.md' | head -1 | cut -d: -f1)
echo "$OUT" | tail -n +"$((n + 1))" | grep -E '[0-9]' >/dev/null || fail "no count line after the failure line"
w ticket check "$TICKETS" --cards checkout --spec "$P/no-such-spec.md"
[ "$RC" -eq 2 ] || fail "exit $RC, want 2"
echo "$OUT" | grep -iE 'pass' && fail "a pass count is printed"
echo ok
