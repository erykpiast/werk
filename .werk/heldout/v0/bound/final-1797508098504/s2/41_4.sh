#!/bin/sh
# 41.4: a later build in the same run receives an earlier decision (builder and grader prompts); the views show it; no decision card is on the map yet.
. "$(dirname "$0")/pipeb_lib.sh"
pb_init
pb_target test=true
pb_ticket 01-one.md "One" "mod one" "" app test
pb_ticket 02-two.md "Two" "mod two" "1" app test
pb_set_target
RULE="The product has two narrow write routes, not one general write route."
pb_builder_script '
case "$T" in
  app-01)
    WERK_REAL_MAP=1 werk decide app/01 --question "How does a client write?" --option "Two narrow routes — each one checks its own input" --option "One general write route — one path to maintain" --chosen "Two narrow routes" --rule "'"$RULE"'" --why "Each route checks its own input." --review "A third kind of write appears" --card app
    gate one
    echo one >one.txt;;
  app-02) gate two; echo two >two.txt;;
esac'
pb_builders 4
# The Build press of the page: it places the tickets and runs them as plan app.plan.
pb_post plan.build '{"subtree":"app","actor":"you"}' | tee "$SCRATCH/build.out"
grep -q '"plan"' "$SCRATCH/build.out" || fail "the build press was refused: $(cat "$SCRATCH/build.out")"
PLAN=$(jq -r .plan "$SCRATCH/build.out")
pb_waitfor "the decision on the board" sh -c "curl -s -X POST -H 'content-type: application/json' -d '{}' '$(pb_url)/api/board.list' | jq -e '.result.decisions|length==1' >/dev/null"
# While the run goes on: the ticket view and the plan view.
t=$(pb_api board.ticket '{"id":"app/01"}' | jq -c '.decisions')
echo "ticket view of app/01: $t"
[ "$(printf '%s\n' "$t" | jq -r '.cards[0].rule')" = "$RULE" ] || fail "the ticket view does not show the decision"
[ "$(printf '%s\n' "$t" | jq -r '.cards[0].state')" = recorded ] || fail "the decision does not show as recorded"
echo "plan.detail: $(pb_api plan.detail "{\"id\":\"$PLAN\"}" | jq -c .)"; echo "plan on the board: $(pb_board | jq -c --arg p "$PLAN" '.plans[]?|select(.id==$p)')"
PLANVIEW=ok
pb_api plan.detail "{\"id\":\"$PLAN\"}" | grep -qF "$RULE" || PLANVIEW="the plan view (plan.detail: log and digest only; the plan on the board: steps only) holds no decision"
pb_board | jq -c --arg p "$PLAN" '.plans[]?|select(.id==$p)' | grep -qF "$RULE" || true
# No decision card on the map yet, and nothing for the person to accept.
pb_api map.show '{"id":"app-01-d1"}' | grep -q "no card" || fail "a card of the decision is on the map: $(pb_api map.show '{"id":"app-01-d1"}' | head -c 200)"
grep -qF "app-01-d1" "$PROJ/.werk/log.jsonl" && fail "the map log holds the decision card"
ok search "write routes"
hasnt "app-01-d1"
pb_open one
pb_waitfor "ticket 2 building" sh -c "[ \"\$(curl -s -X POST -H 'content-type: application/json' -d '{}' '$(pb_url)/api/board.list' | jq -r '[.result.tickets[]|select(.id==\"app/02\")][0].column')\" = building ]"
[ "$(pb_col app/01)" = done ] || fail "ticket 1 is not merged when ticket 2 builds"
pb_waitfor "the prompt of builder 2" sh -c "[ \$(grep -c '\"kind\":\"message\",\"role\":\"builder\"' '$WERK_FAKE_SCRIPT.launches.jsonl') -ge 2 ]"
b1=$(pb_prompts builder | sed -n 1p | jq -r .)
b2=$(pb_prompts builder | sed -n 2p | jq -r .)
printf '%s\n' "$b1" | grep -qF "Decisions made during this run" && fail "the first builder prompt holds a decision"
printf '%s\n' "$b2" | grep -qF "Decisions made during this run" || fail "the second builder prompt lacks the section"
printf '%s\n' "$b2" | grep -qF -- "- app/01 d1: $RULE Each route checks its own input." || fail "the second builder prompt lacks the decision"
echo "builder 2 prompt holds the decision"
# Ticket 2 is open while its build runs: its view shows the decisions of the run too? (it recorded none itself)
echo "ticket view of app/02: $(pb_api board.ticket '{"id":"app/02"}' | jq -c '.decisions')"
echo "ticket view of app/01 while ticket 2 builds: $(pb_api board.ticket '{"id":"app/01"}' | jq -c '.decisions')"
pb_open two
pb_waitfor "the run to end" pb_ended
g=$(pb_prompts grader | sed -n 2p | jq -r .)
[ -n "$g" ] || fail "no second grader prompt"
printf '%s\n' "$g" | grep -qF -- "- app/01 d1: $RULE" || fail "the grader of the second build lacks the decision"
pb_prompts grader | sed -n 1p | jq -r . | grep -qF "Decisions made during this run" && fail "the first grader prompt holds a decision"
[ "$PLANVIEW" = ok ] || fail "$PLANVIEW while the run goes on (the ticket view shows it)"
echo PASS
