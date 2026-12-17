. "$(dirname "$0")/hbB_lib.sh"
mk seats "Seats are counted each month" "Seats set the price." "Count at month end.

Round up."
out=$(werk propose seats --ops '[{"tag":"elaborated","old":"Count at month end.","new":"Count when the month ends."}]' 2>&1); rc=$?
echo "$out"
[ $rc -ne 0 ] || fail "the call was not refused"
has "$out" '- "Round up."' || fail "the block Round up. is not printed as at risk"
has "$(q show seats)" "pending" && fail "the card shows a pending change"
out=$(werk propose seats --ops '[{"tag":"elaborated","old":"Count at month end.","new":"Count when the month ends."},{"tag":"removed","old":"Round up."}]' 2>&1) || fail "second call refused: $out"
echo "$out"
shown=$(q show seats); echo "$shown"
has "$shown" "[-" || fail "no [- -] in the card"
has "$shown" "{+" || fail "no {+ +} in the card"
printf '%s\n' "$shown" | grep -F "month" | grep -qE '\[-.*-\].*\{\+.*\+\}|\{\+.*\+\}.*\[-.*-\]' || fail "the first block is not one inline diff"
has "$shown" "[-Round up.-]" || fail "Round up. is not inside [- -]"
echo PASS
