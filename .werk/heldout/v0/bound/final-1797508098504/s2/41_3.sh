#!/bin/sh
# 41.3: a decision with one option is refused until the builder states that no other option was weighed.
. "$(dirname "$0")/pipeb_lib.sh"
pb_init
pb_target test=true
pb_ticket 01-one.md "One" "mod one" "" app test
pb_set_target
pb_builder_script '
D="WERK_REAL_MAP=1 werk decide app/01 --question \"How many items may a list hold?\" --option \"Cap at 5 — a short list is easy to read\" --chosen \"Cap at 5\" --rule \"A list holds at most five items.\" --why \"A short list is easy to read.\" --review \"A person needs more than five items\" --card app"
sh -c "$D" >"$X/first.out" 2>&1; echo $? >"$X/first.rc"
gate again
sh -c "$D --unchallenged \"no other cap was weighed\"" >"$X/second.out" 2>&1; echo $? >"$X/second.rc"
gate end
echo one >one.txt'
pb_builders 4
ok ticket place app
ok run app
pb_waitfor "the first call" test -f "$SCRATCH/first.rc"
echo "first call exit: $(cat "$SCRATCH/first.rc")"
grep -v "directory mismatch" "$SCRATCH/first.out"
[ "$(cat "$SCRATCH/first.rc")" != 0 ] || fail "the record with one option and no statement was not refused"
grep -qF "needs the statement that no other option was weighed" "$SCRATCH/first.out" || fail "the refusal does not say that a statement is needed"
grep -qF 'werk decide app/01 --question "How many items may a list hold?" --option "Cap at 5 — a short list is easy to read" --chosen "Cap at 5"' "$SCRATCH/first.out" || fail "the refusal does not print the call that fixes it"
grep -qF -- '--unchallenged "<why no other option was weighed>"' "$SCRATCH/first.out" || fail "the printed call lacks the statement flag"
[ "$(pb_board | jq '.decisions|length')" = 0 ] || fail "the board shows a decision after the refusal"
pb_open again
pb_waitfor "the second call" test -f "$SCRATCH/second.rc"
grep -v "directory mismatch" "$SCRATCH/second.out"
[ "$(cat "$SCRATCH/second.rc")" = 0 ] || fail "the record with the statement was refused"
b=$(pb_board)
[ "$(printf '%s\n' "$b" | jq '.decisions|length')" = 1 ] || fail "the board shows no decision after the second call"
printf '%s\n' "$b" | jq -c '.decisions[0]'
[ "$(printf '%s\n' "$b" | jq -r '.decisions[0].unchallenged')" = "no other cap was weighed" ] || fail "the decision lacks the statement"
pb_open end
pb_waitfor "the run to end" pb_ended
# At the end of the run the proposed card carries the statement as the builder wrote it.
ok show app-01-d1
has "A list holds at most five items."
c=$(pb_api map.show '{"id":"app-01-d1"}')
printf '%s\n' "$c" | jq -c '.card|{id,ghost,status,title,unchallenged,who}'
[ "$(printf '%s\n' "$c" | jq -r '.card.unchallenged')" = "no other cap was weighed" ] || fail "the proposed card does not carry the statement: $(printf '%s\n' "$c" | jq -r '.card.unchallenged')"
echo PASS
