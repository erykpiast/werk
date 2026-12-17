#!/bin/sh
# 41.5: at the run's end each decision becomes a decided card, and the review reworks the run's proposals before G2 opens.
. "$(dirname "$0")/pipeb_lib.sh"
pb_init
pb_card app-basis "A payment is retried three times."
pb_target test=true
PB_CITES="app app-basis"
pb_ticket 01-one.md "One" "mod one" "" "app, app-basis" test
pb_set_target
RULE1="A write goes through one of two narrow routes."
RULE2="A payment is retried three times."
pb_builder_script '
WERK_REAL_MAP=1 werk decide app/01 --question "How is a write routed?" --option "One general route — one path to keep" --option "Two narrow routes — each checks its own input" --chosen "Two narrow routes" --rule "'"$RULE1"'" --why "Each route checks its own input." --review "A third kind of write appears" --card app --card app-basis --basis "app-basis — the retry count that each route reuses"
WERK_REAL_MAP=1 werk decide app/01 --question "How many tries does a payment get?" --option "Three — enough" --option "Five — too many for a stuck payment" --chosen "Three" --rule "'"$RULE2"'" --why "Three is enough." --review "A payment needs more than three tries" --card app
echo one >one.txt'
REVIEW="$(pb_reply \
  "$(pb_run 'werk discard app-01-d2')" \
  "$(pb_run 'werk add app-retries --title "A payment is retried three times, in every flow." --why "The rule is general." --parent app')" \
  "$(pb_run 'werk propose app-basis --why "A payment is retried at most three times, with a pause between tries."')" \
  "$(pb_say '{"group": "Writes", "card": "app-01-d1", "sentence": "Writes use two narrow routes.", "change": "kept"}
{"group": "Payments", "card": "app-retries", "sentence": "The retry rule, now general.", "change": "reworked: discarded #app-01-d2, proposed #app-retries"}
{"group": "Payments", "card": "app-01-d2", "sentence": "The first form of the retry rule repeats #app-basis.", "change": "discarded"}')" \
  "$(pb_result 0.1)")"
PB_EXTRA_ROLES=",\"run-review\":{\"replies\":[$REVIEW]}"
pb_builders 4
accepted_before=$(grep -c '"map:accepted"' "$PROJ/.werk/log.jsonl")
ok ticket place app
ok run app --wait
echo "$OUT" | grep -A12 "Cards the run proposed"
c=$(pb_api map.show '{"id":"app-01-d1"}')
printf '%s\n' "$c" | jq -c '.card|{id,ghost,status,title,who,parent,kills}'
printf '%s\n' "$c" | jq -c '{links:.links,options:.proof.options}'
[ "$(printf '%s\n' "$c" | jq -r '.card.title')" = "$RULE1" ] || fail "the card is not titled by the rule"
[ "$(printf '%s\n' "$c" | jq -r '.card.parent')" = app ] || fail "the card is not under the card it refines"
[ "$(printf '%s\n' "$c" | jq -r '.card.status')" = decided ] || fail "the card is not decided"
[ "$(printf '%s\n' "$c" | jq -r '.card.who')" = you ] || fail "the person is not the decider"
[ "$(printf '%s\n' "$c" | jq -r '.card.ghost')" = true ] || fail "the card is not a proposal (ghost)"
[ "$(printf '%s\n' "$c" | jq -r '.card.kills[0].text')" = "A third kind of write appears" ] || fail "the review condition is not the kill criterion"
printf '%s\n' "$c" | jq -c '.links[]?' | grep -F '"app-basis"' | grep -qF "the retry count that each route reuses" || fail "no depends_on link to the basis card with the reason of the builder"
[ "$(printf '%s\n' "$c" | jq -c '[.proof.options[]|[.id,.title]]')" = '[["app-01-d1:opt0","One general route"]]' ] || fail "the rejected options are: $(printf '%s\n' "$c" | jq -c '[.proof.options[]|[.id,.title]]')"
printf '%s\n' "$c" | jq -r '.proof.options[]|.title' | grep -qF "Two narrow routes" && fail "the chosen option is listed as rejected"
# The review: the repeated card is discarded, a reworked card is proposed, and the contradicted decided card has a proposed amend.
pb_api map.show '{"id":"app-01-d2"}' | grep -q "no card" || fail "the repeated card is still on the map"
r=$(pb_api map.show '{"id":"app-retries"}'); printf '%s\n' "$r" | jq -c '.card|{id,ghost,parent}'
[ "$(printf '%s\n' "$r" | jq -r '.card.ghost')" = true ] || fail "the reworked card is not proposed"
ok show app-basis
has "A payment is retried at most three times, with a pause between tries."
# The digest.
d=$(pb_board | jq -r '.runs[0].digest')
printf '%s\n' "$d" | sed -n '/Cards the run proposed/,/^## Merged/p'
printf '%s\n' "$d" | grep -qF "### Writes" || fail "the digest has no group Writes"
printf '%s\n' "$d" | grep -qF "### Payments" || fail "the digest has no group Payments"
printf '%s\n' "$d" | grep -qF "Writes use two narrow routes." || fail "the digest lacks the sentence of d1"
printf '%s\n' "$d" | grep -qF "(reworked: discarded #app-01-d2, proposed #app-retries)" || fail "the digest lacks what was discarded or proposed"
printf '%s\n' "$d" | grep -qF "proposed an amend of #app-basis" || fail "the digest lacks the amend"
# The review accepted nothing, and ended before G2 opened.
accepted_after=$(grep -c '"map:accepted"' "$PROJ/.werk/log.jsonl")
[ "$accepted_before" = "$accepted_after" ] || fail "a card was accepted during the run ($accepted_before -> $accepted_after)"
[ "$(pb_board | jq -r '.runs[0].gate')" = open ] || fail "G2 is not open"
[ "$(pb_api pipeline.read | jq -r '.steps[]|select(.kind=="run-review")|.result')" = green ] || fail "the review step did not end green"
grep -h '"board:' "$PROJ/.werk/board.jsonl" | jq -r '.type' | tail -8 | tr '\n' ' '; echo
echo PASS
