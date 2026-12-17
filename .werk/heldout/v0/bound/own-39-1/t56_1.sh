#!/bin/sh
. "$(dirname "$0")/t56_lib.sh"
real seats --body 'Count at month end.

Round up.'
decide seats
no propose seats --why "Counted monthly." --ops '[{"tag":"elaborated","old":"Count at month end.","new":"Count at month end, on the last day."}]'
has "Round up."
ok show seats
hasnt "pending"
ok propose seats --ops '[{"tag":"elaborated","old":"Count at month end.","new":"Count at month end, on the last day."},{"tag":"removed","old":"Round up."}]'
ok show seats
line=$(echo "$OUT" | grep -F "Count at month")
echo "$line" | grep -F '[-' >/dev/null || fail "no [- in the first block: $line"
echo "$line" | grep -F -- '-]' >/dev/null || fail "no -] in the first block: $line"
echo "$line" | grep -F '{+' >/dev/null || fail "no {+ in the first block: $line"
echo "$line" | grep -F '+}' >/dev/null || fail "no +} in the first block: $line"
[ "$(echo "$OUT" | grep -cF "Count at month")" -eq 1 ] || fail "the first block is not one inline diff"
has '[-Round up.-]'
echo PASS
