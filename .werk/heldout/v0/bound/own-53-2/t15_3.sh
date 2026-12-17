#!/bin/sh
# 15.3: an edit mixing words and who is refused whole.
. "$(dirname "$0")/t12_lib.sh"
card q-seats "We charge per seat" 
ok edit q-seats --body "Charge per seat"
ok show q-seats
before=$(wc -l < "$LOG")
no edit q-seats --body "Charge per active seat" --who me
has "one call writes one event"
after=$(wc -l < "$LOG")
ok show q-seats
has "Charge per seat"
echo "$OUT" | grep -F "Charge per active seat" >/dev/null && fail "body changed"
echo "$OUT" | grep -iE "who.*(me|you)" >/dev/null && fail "decider shown"
[ "$before" -eq "$after" ] || fail "log grew"
