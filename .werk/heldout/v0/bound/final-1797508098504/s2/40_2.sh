#!/bin/sh
# 40.2: a step that is green on the base commit too leaves the gate; a step that is red on two passes leaves the gate; the ticket merges; the digest lists step two.
. "$(dirname "$0")/pipeb_lib.sh"
pb_init
pb_target test=true
PB_WHAT="Build a rename button. The project already has a README."
pb_ticket 01-rename.md "Rename button" "rename button" "" app test
pb_set_target
pb_builder_script 'if [ "$P" = 1 ]; then echo one >one.txt; else echo two >two.txt; fi'
S1="Given a project with a README
When the user opens the project
Then the README is there"
S2="Given a project with a rename button
When the user renames a card
Then the card shows its new name"
AUTH="$(pb_say "$S1
Cards: app

$S2
Cards: app")"
PB_EXTRA_ROLES=",\"step-author\":{\"replies\":[$(pb_reply "$AUTH" "$(pb_result 0.1)")]},\"binder\":{\"replies\":[$(pb_bound_reply s1 'test -f "$WERK_HELD_CHECKOUT/README"' s2 'echo "no rename button on the card"; exit 1'),$(pb_bound_reply s2 'echo "still no rename button"; exit 1')]}"
pb_builders 6
ok ticket place app
ok run app --wait
b=$(pb_board)
printf '%s\n' "$b" | jq -c '[.tickets[]|[.id,.column,.passes]]'
[ "$(pb_col app/01)" = done ] || fail "the ticket is $(pb_col app/01), not done"
echo "held-out lines by pass (board log):"
grep -h '"board:held-out"' "$PROJ/.werk/board.jsonl" | jq -c '[.pass,[.lines[]|[.step,.result]]]'
p1=$(grep -h '"board:held-out"' "$PROJ/.werk/board.jsonl" | jq -c 'select(.pass==1)|[.lines[]|[.step,.result]]')
[ "$p1" = '[["s1","left"],["s2","red"]]' ] || fail "held lines after pass 1: $p1"
grep -h '"board:held-out"' "$PROJ/.werk/board.jsonl" | jq -r 'select(.pass==1)|.lines[]|select(.step=="s1")|.note' | grep -qF "green on the base commit too" || fail "s1 does not leave the gate for being green on the base commit"
# step one was green on the candidate and on the base commit (checks in the pipeline log).
pb_api pipeline.read | jq -r '.steps[]|select(.kind=="held-check")|[.id,.result]|join(" ")'
pb_api pipeline.read | jq -e '[.steps[]|select(.kind=="held-check" and (.id|test("p1.held-out.test-s1$")) and .result=="green")]|length==1' >/dev/null || fail "s1 did not run green on the candidate"
pb_api pipeline.read | jq -e '[.steps[]|select(.kind=="held-check" and (.id|test("p1.held-out.base-s1$")) and .result=="green")]|length==1' >/dev/null || fail "s1 did not run green on the base commit"
# step two went back to the builder as text, and not step one.
p2=$(pb_prompts builder | sed -n 2p | jq -r .)
printf '%s\n' "$p2" | grep -qF "Then the card shows its new name" || fail "pass 2 prompt lacks the text of step two"
printf '%s\n' "$p2" | grep -qF "no rename button on the card" || fail "pass 2 prompt lacks what the test of step two saw"
printf '%s\n' "$p2" | grep -qF "Then the README is there" && fail "pass 2 prompt holds step one"
p3=$(grep -h '"board:held-out"' "$PROJ/.werk/board.jsonl" | jq -c 'select(.pass==2)|[.lines[]|[.step,.result]]')
[ "$p3" = '[["s1","left"],["s2","left"]]' ] || fail "held lines after pass 2: $p3"
[ "$(pb_board | jq -r '.tickets[0].passes')" = 2 ] || fail "ticket did not merge on pass 2"
d=$(pb_board | jq -r '.runs[0].digest')
printf '%s\n' "$d" | grep -F "app/01 s"
printf '%s\n' "$d" | grep -F "app/01 s2" | grep -qF "red" || fail "the digest does not list step two as red"
printf '%s\n' "$d" | grep -qF "app/01 s2" || fail "the digest has no line for step two"
echo PASS
