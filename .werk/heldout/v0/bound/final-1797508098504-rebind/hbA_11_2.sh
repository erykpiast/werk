#!/bin/sh
. "$(dirname "$0")/hbA_lib.sh"
cd "$WORK"
card billing what; card seat-count billing; card invoice-pdf billing
# The person runs the removal (--actor you): an agent's removal only waits for the person to accept it.
run remove billing --reparent --actor you
[ $RC -eq 0 ] || fail "remove --reparent failed"
run show billing
[ $RC -ne 0 ] || fail "billing is still in the map after the removal"
run removed
echo "$OUT" | grep -q "#billing" || fail "removed does not list billing"
run show what
echo "$OUT" | grep -q "#seat-count --refines--> #what" || fail "seat-count is not directly under what"
echo "$OUT" | grep -q "#invoice-pdf --refines--> #what" || fail "invoice-pdf is not directly under what"
echo "$OUT" | grep -q "#billing" && fail "billing is still shown under what"
run restore billing --actor you
[ $RC -eq 0 ] || fail "restore failed"
run show what
echo "$OUT" | grep -q "#billing --refines--> #what" || fail "billing is not back under what"
echo "$OUT" | grep -q "#seat-count --refines--> #what" && fail "seat-count is still directly under what"
run show billing
echo "$OUT" | grep -q "#seat-count --refines--> #billing" || fail "seat-count is not under billing again"
echo "$OUT" | grep -q "#invoice-pdf --refines--> #billing" || fail "invoice-pdf is not under billing again"
run remove what --actor you
[ $RC -ne 0 ] || fail "remove what succeeded"
echo "$OUT" | grep -qi "what.*cannot\|never removed\|top card" || fail "the refusal does not say what cannot be removed"
run show what
[ $RC -eq 0 ] || fail "what is gone"
echo PASS
