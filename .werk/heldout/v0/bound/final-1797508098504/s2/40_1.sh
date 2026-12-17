#!/bin/sh
# 40.1: a red held-out step reaches the builder as text (no test code), and the kept test runs again on pass 2 with no new binder.
. "$(dirname "$0")/pipeb_lib.sh"
pb_init
pb_target test=true
PB_WHAT="Build a search box that updates the results as the user types."
pb_ticket 01-search.md "Search box" "search box" "" app test
pb_set_target
pb_builder_script 'if [ "$P" = 1 ]; then echo one >one.txt; else gate p2; echo found >search.txt; fi'
STEP="Given a project with a list of results
When the user types in the search box
Then the results update as the user types"
PB_EXTRA_ROLES=",\"step-author\":{\"replies\":[$(pb_author_reply "$STEP")]},\"binder\":{\"replies\":[$(pb_bound_reply s1 'test -f "$WERK_HELD_CHECKOUT/search.txt" || { echo "the results did not update while typing"; exit 1; }')]}"
pb_builders 4
ok ticket place app
ok run app
pb_waitfor "the step to show red" sh -c "[ \"\$(curl -s -X POST -H 'content-type: application/json' -d '{}' '$(pb_url)/api/board.list' | jq -c '[.result.tickets[0].held[]?|[.step,.result]]')\" = '[[\"s1\",\"red\"]]' ]"
echo "held after pass 1: $(pb_held)"
[ "$(pb_launches step-author)" = 1 ] || fail "step author launched $(pb_launches step-author) times"
pb_prompts step-author | jq -r . | grep -qF "search box that updates the results as the user types" || fail "the step author prompt lacks the brief"
pb_prompts step-author | jq -r . | grep -qF "#app" || fail "the step author prompt lacks the cited card"
ls "$PROJ/.werk/held-out/app-01/" 2>/dev/null; cat "$PROJ/.werk/held-out/app-01/steps.json" 2>/dev/null; echo
# The builder of pass 2 has started (it waits at its gate): its prompt is on record.
pb_waitfor "the second builder prompt" sh -c "[ \$(cat '$WERK_FAKE_SCRIPT.launches.jsonl' | grep -c '\"kind\":\"message\",\"role\":\"builder\"') -ge 2 ]"
p2=$(pb_prompts builder | sed -n 2p | jq -r .)
printf '%s\n' "$p2" | grep -qF "Then the results update as the user types" || fail "pass 2 prompt lacks the words of the red step"
printf '%s\n' "$p2" | grep -qF "the results did not update while typing" || fail "pass 2 prompt lacks what the test saw"
for bad in WERK_HELD_CHECKOUT "test -f" mktemp check.sh WERK_HELD_BASE; do
  printf '%s\n' "$p2" | grep -qF -- "$bad" && fail "pass 2 prompt holds test code: $bad"
done
echo "pass 2 prompt has the step words and what the test saw, no test code"
[ "$(pb_launches binder)" = 1 ] || fail "binder launches: $(pb_launches binder)"
pb_open p2
pb_waitfor "the run to end" pb_ended
[ "$(pb_held)" = '[["s1","green"]]' ] || fail "held after pass 2: $(pb_held)"
[ "$(pb_launches binder)" = 1 ] || fail "a new binder session started on pass 2: $(pb_launches binder) launches"
[ "$(pb_launches step-author)" = 1 ] || fail "a second step author started"
pb_board | jq -c '[.tickets[]|[.id,.column,.passes]]'
[ "$(pb_col app/01)" = done ] || fail "ticket is $(pb_col app/01)"
echo PASS
