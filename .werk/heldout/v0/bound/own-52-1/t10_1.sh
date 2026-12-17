#!/bin/sh
. "$(dirname "$0")/t10_lib.sh"
new_project p; serve_in "$SCRATCH/p"; cd "$SCRATCH/p"
decided_card billing "Billing"
ok add x --title "We charge per seat" --why "The invoice needs a seat price" --body "Each seat costs the same" --actor you
ok accept x --actor you
ok show x
BEFORE=$OUT
expect 1 "cannot be decided" status x decided
REFUSAL=$OUT
# four entries, in the order who, basis, option, kill
ENTRIES=$(echo "$REFUSAL" | grep -E '^- [a-z]+:' | sed -E 's/^- ([a-z]+):.*/\1/' | tr '\n' ' ')
[ "$ENTRIES" = "who basis option kill " ] || fail "entries are '$ENTRIES', want 'who basis option kill '"
# every entry has a full command with x filled in
for fact in who basis option kill; do
  echo "$REFUSAL" | awk -v f="- $fact:" 'index($0,f)==1{on=1;next} /^- /{on=0} on' | grep -Eq "werk [a-z]+ x( |:)" || fail "entry $fact has no command with x filled in"
done
echo "$REFUSAL" | grep -q "<id>\|#<" && fail "a command still has a placeholder for the card id"
ok show x
[ "$OUT" = "$BEFORE" ] || fail "x changed after the refusal"
is_status x open
run kill x --form metric
[ "$RC" -ne 0 ] || fail "a bare metric kill was accepted"
for w in source metric threshold window sample; do echo "$OUT" | grep -iq "$w" || fail "refusal does not name '$w'"; done
ok edit x --who you --actor you
ok link x billing --type depends_on --why "The price per seat is a billing rule" --actor you
ok add x:opt0 --kind option --title "Charge per account" --why_not "Accounts differ in size" --actor you
ok link x:opt0 x --type alternative_to --actor you
ok accept x:opt0 --actor you
ok kill x --form revisit --actor you
ok status x decided --actor you
is_status x decided
for part in "We charge per seat" "The invoice needs a seat price" "Each seat costs the same"; do
  echo "$BEFORE" | grep -qF "$part" || fail "'$part' not in the card before"
  echo "$OUT" | grep -qF "$part" || fail "'$part' is gone after the decision"
done
