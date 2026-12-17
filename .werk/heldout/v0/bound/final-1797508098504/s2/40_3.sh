#!/bin/sh
# 40.3: a binder that times out leaves its steps not run and the pass green; the next candidate gets a new binder session.
. "$(dirname "$0")/pipeb_lib.sh"
export WERK_HELD_BINDER_LIMIT_MS=3000
pb_init
pb_target test=true
printf 'value=0\nother\n' >"$TARGET/shared.txt"; tg add -A; tg commit -q -m "a shared file"
PB_WHAT="Build a rename button."
pb_ticket 01-rename.md "Rename button" "rename button" "" app test
pb_set_target
# Pass 1 changes shared.txt. Between its review and the merge, the main line changes the same line, so the merge queue sends the ticket back: a second candidate.
pb_builder_script 'if git rev-parse -q --verify MERGE_HEAD >/dev/null; then printf "value=resolved\nother\n" >shared.txt; else printf "value=1\nother\n" >shared.txt; fi'
cat >"$SCRATCH/movemain.sh" <<EOT
cd "$TARGET" && printf 'value=main\nother\n' >shared.txt && git -c user.name=t -c user.email=t@t commit -q -am "the main line moves"
EOT
PB_REVIEWER1="$(pb_reply "$(pb_run "sh $SCRATCH/movemain.sh")" "$(pb_say 'Nothing to report.')" "$(pb_result 0.1)")"
S1="Given a project with a card
When the user renames the card
Then the card shows its new name"
AUTH="$(pb_say "$S1
Cards: app")"
# Binder 1 takes longer than its limit; binder 2 binds the step with a test that passes.
PB_EXTRA_ROLES=",\"step-author\":{\"replies\":[$(pb_reply "$AUTH" "$(pb_result 0.1)")]},\"binder\":{\"replies\":[$(pb_reply "$(pb_wait 20000)" "$(pb_result 0.2)"),$(pb_bound_reply s1 'grep -q resolved "$WERK_HELD_CHECKOUT/shared.txt" || { echo "the card does not show its new name"; exit 1; }')]}"
pb_builders 6
ok ticket place app
ok run app --wait
printf '%s\n' "$(pb_board | jq -c '[.tickets[]|[.id,.column,.passes,.builds]]')"
echo "held-out lines by pass (board log):"
grep -h '"board:held-out"' "$PROJ/.werk/board.jsonl" | jq -c '[.pass,[.lines[]|[.step,.result,.note]]]'
p1=$(grep -h '"board:held-out"' "$PROJ/.werk/board.jsonl" | sed -n 1p | jq -c '[.lines[]|[.step,.result]]')
[ "$p1" = '[["s1","not-run"]]' ] || fail "held lines after pass 1: $p1 (want one step, not-run, none red)"
grep -h '"board:held-out"' "$PROJ/.werk/board.jsonl" | sed -n 1p | jq -r '.lines[0].note' | grep -qF "time limit" || fail "the note of the not-run step does not say the binder hit its time limit"
# The pass is green: the held-out step of the first candidate is green, and no step is red.
pb_api pipeline.read | jq -r '.steps[]|select(.kind=="pass" or .kind=="held-out" or .kind=="binder" or .kind=="merge")|[.id,.kind,.result,(.cause//"")]|join(" ")'
[ "$(pb_api pipeline.read | jq -r '.steps[]|select(.id=="app-01.b1.p1")|.result')" = green ] || fail "pass 1 is not green"
[ "$(pb_api pipeline.read | jq -r '.steps[]|select(.id=="app-01.b1.p1.held-out")|.result')" = green ] || fail "the held-out step of pass 1 is not green"
# Pass 2 is the next candidate: a new binder session binds the step.
[ "$(pb_launches binder)" = 2 ] || fail "binder launches: $(pb_launches binder), want 2"
pb_prompts binder | sed -n 2p | jq -r . | grep -qF "Then the card shows its new name" || fail "the second binder was not asked for the not-run step"
p2=$(grep -h '"board:held-out"' "$PROJ/.werk/board.jsonl" | sed -n 2p | jq -c '[.lines[]|[.step,.result]]')
[ "$p2" = '[["s1","green"]]' ] || fail "held lines after pass 2: $p2"
[ "$(pb_col app/01)" = done ] || fail "ticket is $(pb_col app/01)"
echo PASS
