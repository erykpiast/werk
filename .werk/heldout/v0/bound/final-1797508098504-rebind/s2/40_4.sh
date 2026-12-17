#!/bin/sh
# 40.4: a binder that edits a product file outside its folder has its whole report void; the steps are not run; the pass does not fail.
. "$(dirname "$0")/pipeb_lib.sh"
pb_init
pb_target test=true
PB_WHAT="Build a rename button."
pb_ticket 01-rename.md "Rename button" "rename button" "" app test
pb_set_target
pb_builder_script 'echo one >one.txt'
S1="Given a project with a card
When the user renames the card
Then the card shows its new name"
AUTH="$(pb_say "$S1
Cards: app")"
# The binder binds the step, and also edits README, a product file of the checkout.
BIND=$(pb_bound_reply s1 'echo "the card does not show its new name"; exit 1' | jq -c '.[0:-2] + [{"edit":{"path":"README","content":"fitted to the test\n"}}] + .[-2:]')
PB_EXTRA_ROLES=",\"step-author\":{\"replies\":[$(pb_reply "$AUTH" "$(pb_result 0.1)")]},\"binder\":{\"replies\":[$BIND]}"
pb_builders 4
ok ticket place app
ok run app --wait
pb_board | jq -c '[.tickets[]|[.id,.column,.passes,.builds]]'
grep -h '"board:held-out"' "$PROJ/.werk/board.jsonl" | jq -c '[.pass,[.lines[]|[.step,.result,.note]]]'
first=$(grep -h '"board:held-out"' "$PROJ/.werk/board.jsonl" | sed -n 1p)
[ "$(printf '%s\n' "$first" | jq -c '[.lines[]|[.step,.result]]')" = '[["s1","not-run"]]' ] || fail "held lines of the first candidate: $(printf '%s\n' "$first" | jq -c '[.lines[]|[.step,.result]]')"
printf '%s\n' "$first" | jq -r '.lines[0].note' | grep -F "README" | grep -qF "void" || fail "the note does not say that the report is void because of README"
# No step is green or red anywhere on the board, and no held-out test ran.
[ "$(grep -h '"board:held-out"' "$PROJ/.werk/board.jsonl" | jq -r '.lines[].result' | grep -cE '^(green|red)$')" = 0 ] || fail "a step showed green or red"
pb_api pipeline.read | jq -r '.steps[]|select(.kind=="held-check")|.id' | grep . && fail "a held-out test ran after a void report"
pb_api pipeline.read | jq -r '.steps[]|select(.kind=="pass" or .kind=="held-out" or .kind=="binder")|[.id,.kind,.result,(.cause//"")]|join(" ")'
[ "$(pb_api pipeline.read | jq -r '.steps[]|select(.id=="app-01.b1.p1")|.result')" = green ] || fail "the pass failed"
[ "$(pb_col app/01)" = done ] || fail "ticket is $(pb_col app/01)"
[ "$(pb_board | jq -r '.tickets[0].passes')" = 1 ] || fail "the ticket needed more than one pass"
[ "$(cat "$TARGET/README")" = "target" ] || fail "the product file README changed in the target"
echo PASS
