#!/bin/sh
. "$(dirname "$0")/t10_lib.sh"
new_project p; serve_in "$SCRATCH/p"; cd "$SCRATCH/p"
card z "Seats are billed monthly"
ok edit z --who you --actor you
ok kill z --form revisit --actor you
run edit z --unchallenged "" --actor you
[ "$RC" -ne 0 ] || fail "an empty waiver was accepted"
has 'edit z --unchallenged "<'
has "reason"
run status z decided --actor you
[ "$RC" -ne 0 ] || fail "z was decided with no option"
has "^- option:"
run edit z --unchallenged "nothing else was weighed" --actor you
[ "$RC" -eq 0 ] || fail "the waiver with a reason failed"
ok status z decided --actor you
is_status z decided
has "nothing else was weighed"
