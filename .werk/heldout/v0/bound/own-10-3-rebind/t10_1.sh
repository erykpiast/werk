#!/bin/sh
. "$(dirname "$0")/t10_lib.sh"
new_project p; serve_in "$SCRATCH/p"; cd "$SCRATCH/p"
decided_card billing "Billing"
ok add x --title "We charge per seat" --why "Reason of x" --body "Body of x" --actor you
ok accept x --actor you
ok show x
BEFORE=$OUT
run status x decided --actor you
[ "$RC" -ne 0 ] || fail "a bare card was decided"
REFUSAL=$OUT
# four entries, in order: who decides, basis, option, kill criterion
echo "$REFUSAL" | grep -Ei "who|decides" >/dev/null || fail "no who-decides entry"
echo "$REFUSAL" | grep -Ei "basis|depends_on|link" >/dev/null || fail "no basis entry"
echo "$REFUSAL" | grep -Ei "option" >/dev/null || fail "no option entry"
echo "$REFUSAL" | grep -Ei "kill" >/dev/null || fail "no kill criterion entry"
N=$(echo "$REFUSAL" | grep -Ec '^- ')
[ "$N" -eq 4 ] || fail "the refusal has $N entries, want 4"
echo "$REFUSAL" | grep '^- ' | sed -n 1p | grep -Eiq "who" || fail "entry 1 is not who decides"
echo "$REFUSAL" | grep '^- ' | sed -n 2p | grep -Eiq "basis|link" || fail "entry 2 is not basis"
echo "$REFUSAL" | grep '^- ' | sed -n 3p | grep -Eiq "option" || fail "entry 3 is not option"
echo "$REFUSAL" | grep '^- ' | sed -n 4p | grep -Eiq "kill" || fail "entry 4 is not kill criterion"
# each entry shows a full command with X filled in
echo "$REFUSAL" | grep '^- ' | while IFS= read -r l; do
  echo "$l" | grep -Eq 'werk [a-z]+ x( |$)' || { echo "FAIL: entry has no command with x: $l"; exit 1; }
done || exit 1
is_status x open
run kill x --form metric --actor you
[ "$RC" -ne 0 ] || fail "a metric kill criterion with nothing was accepted"
for w in source metric threshold window sample; do has "$w"; done
ok edit x --who you --actor you
ok link x billing --type depends_on --why "Pricing follows billing" --actor you
ok add x:opt0 --kind option --title "Flat fee" --why_not "Hides the cost of heavy users" --actor you
ok accept x:opt0 --actor you
ok link x:opt0 x --type alternative_to --why "A flat fee was weighed" --actor you
ok kill x --form revisit --actor you
ok status x decided --actor you
is_status x decided
ok show x
has "We charge per seat"
has "Reason of x"
has "Body of x"
