#!/bin/sh
# 41.1: a build opens a card obligation and closes it with a recorded decision.
. "$(dirname "$0")/pipeb_lib.sh"
PB_TITLE="Each agent carries its role outside the prompt"
pb_init agent-role
pb_target test=true
PB_WHAT="Build the role of an agent."
pb_ticket 01-role.md "Agent role" "agent role" "" agent-role test
pb_set_target
pb_builder_script '
gate pre
WERK_REAL_MAP=1 werk decide agent-role/01 --question "Where does an agent get its role?" --option "In the prompt — a person can read it" --option "In the environment — the prompt stays free of it" --chosen "In the environment" --rule "An agent reads its role from the environment, never from the prompt." --why "The role stays the same when the prompt changes." --review "A role that must change in the middle of a session" --card agent-role
gate post
echo role >one.txt'
pb_builders 4
ok ticket place agent-role
ok run agent-role
pb_waitfor "the obligation to open" sh -c "curl -s -X POST -H 'content-type: application/json' -d '{}' '$(pb_url)/api/board.list' | jq -e '.result.obligations|length==1' >/dev/null"
ob=$(pb_board | jq -c '.obligations[0]')
echo "obligation: $ob"
[ "$(printf '%s\n' "$ob" | jq -r '.ticket')" = "agent-role/01" ] || fail "the obligation does not name the ticket"
[ "$(printf '%s\n' "$ob" | jq -r '.cards|join(",")')" = "agent-role" ] || fail "the obligation does not name the cited card"
[ "$(printf '%s\n' "$ob" | jq -r '.status')" = open ] || fail "the obligation is not open"
id=$(printf '%s\n' "$ob" | jq -r '.id')
# No card of the map shows the obligation: not in the log of the map, not on the cards.
grep -qF "$id" "$PROJ/.werk/log.jsonl" && fail "the map log holds the obligation $id"
ok show agent-role
hasnt "$id"
ok show what
hasnt "$id"
ok search "role"
hasnt "$id"
# The builder decides.
pb_open pre
pb_waitfor "the decision on the board" sh -c "curl -s -X POST -H 'content-type: application/json' -d '{}' '$(pb_url)/api/board.list' | jq -e '.result.decisions|length==1' >/dev/null"
b=$(pb_board)
printf '%s\n' "$b" | jq -c '.decisions[0]'
printf '%s\n' "$b" | jq -c '.obligations[0]'
[ "$(printf '%s\n' "$b" | jq -r '.obligations[0].status')" = decided ] || fail "the obligation is not closed by the decision"
[ "$(printf '%s\n' "$b" | jq -r '.obligations[0].decisions')" = 1 ] || fail "the obligation does not count the decision"
d=$(printf '%s\n' "$b" | jq -c '.decisions[0]')
[ "$(printf '%s\n' "$d" | jq -r '.options|length')" = 2 ] || fail "the decision does not hold two options"
[ "$(printf '%s\n' "$d" | jq -r '.chosen')" = 1 ] || fail "the chosen option is not marked by its place (1)"
[ "$(printf '%s\n' "$d" | jq -r '.card')" = agent-role ] || fail "the refined card is not agent-role"
printf '%s\n' "$d" | jq -r '.rule, .why, .review, .question' | grep -c . | grep -qx 4 || fail "the decision lacks a rule, why, review or question"
[ "$(printf '%s\n' "$d" | jq -r '.obligation')" = "$id" ] || fail "the decision does not name the obligation"
# The open ticket (still building) shows the decision that its build proposed.
[ "$(pb_col agent-role/01)" = building ] || fail "the ticket is not building"
t=$(pb_api board.ticket '{"id":"agent-role/01"}')
printf '%s\n' "$t" | jq -c '.decisions'
[ "$(printf '%s\n' "$t" | jq -r '.decisions.started')" = true ] || fail "the ticket view shows no started build"
[ "$(printf '%s\n' "$t" | jq -r '.decisions.cards[0].id')" = "agent-role-01-d1" ] || fail "the ticket does not show the decision"
[ "$(printf '%s\n' "$t" | jq -r '.decisions.cards[0].rule')" = "An agent reads its role from the environment, never from the prompt." ] || fail "the ticket shows another rule"
grep -qF "agent-role-01-d1" "$PROJ/.werk/log.jsonl" && fail "a card of the decision is on the map already"
pb_open post
pb_waitfor "the run to end" pb_ended
echo PASS
