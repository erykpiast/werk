#!/bin/sh
. "$(dirname "$0")/t55_lib.sh"
ok add one --title "One" --why w --body b --parent what
ok add two --title "Two" --why w --body b --parent what
ok add three --title "Three" --why w --body b --parent what
ok events -n 2
[ "$(lines "$OUT")" -eq 2 ] || fail "want 2 lines"
l1=$(printf '%s\n' "$OUT" | sed -n 1p); l2=$(printf '%s\n' "$OUT" | sed -n 2p)
echo "$l1" | grep -Eq '^[0-9]+[[:space:]]+added[[:space:]].*two' || fail "line 1: $l1"
echo "$l2" | grep -Eq '^[0-9]+[[:space:]]+added[[:space:]].*three' || fail "line 2: $l2"
p1=${l1%%[[:space:]]*}; p2=${l2%%[[:space:]]*}
[ $((p2 - p1)) -eq 1 ] || fail "positions not consecutive: $p1 $p2"
echo "$OUT" | awk '{print $3}' | grep -Eq '^#?(one|what|how)$' && fail "older events shown"
exit 0
