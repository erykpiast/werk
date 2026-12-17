#!/bin/sh
# 41.2: a second build of a ticket has its own obligation; "no new decision" naming the cited card closes it; a build with no record leaves it open.
. "$(dirname "$0")/pipeb_lib.sh"
pb_init
pb_target test=true
printf 'value=0\nother\n' >"$TARGET/shared.txt"; tg add -A; tg commit -q -m "a shared file"
pb_ticket 01-one.md "One" "mod one" "" app test
pb_ticket 02-two.md "Two" "mod two" "1" app test
pb_set_target
pb_builder_script '
OBL() { grep -h "\"board:obligation-opened\"" "$X/proj/.werk/board.jsonl" | jq -r --arg t "$1" "select(.id==\$t)|.obligation" | tail -1; }
case "$T" in
  app-01)
    if git rev-parse -q --verify MERGE_HEAD >/dev/null; then
      gate b2
      printf "value=resolved\nother\n" >shared.txt
      WERK_REAL_MAP=1 werk followed "$(OBL app/01)" --cards app
    else
      printf "value=1\nother\n" >shared.txt
      WERK_REAL_MAP=1 werk followed "$(OBL app/01)" --cards app
    fi;;
  app-02) echo two >two.txt;;
esac'
cat >"$SCRATCH/movemain.sh" <<EOT
cd "$TARGET" && printf 'value=main\nother\n' >shared.txt && git -c user.name=t -c user.email=t@t commit -q -am "the main line moves"
EOT
PB_REVIEWER1="$(pb_reply "$(pb_run "sh $SCRATCH/movemain.sh")" "$(pb_say 'Nothing to report.')" "$(pb_result 0.1)")"
pb_builders 8
ok ticket place app
ok run app
obl_count() { pb_board | jq "[.obligations[]|select(.ticket==\"app/01\")]|length"; }
pb_waitfor "the second obligation of ticket 1" sh -c "[ \"\$(curl -s -X POST -H 'content-type: application/json' -d '{}' '$(pb_url)/api/board.list' | jq '[.result.obligations[]|select(.ticket==\"app/01\")]|length')\" = 2 ]"
pb_board | jq -c '.obligations[]|{id,ticket,status,followed,decisions}'
[ "$(pb_board | jq -r '[.obligations[]|select(.ticket=="app/01")][0].status')" = followed ] || fail "the first obligation is not closed"
second=$(pb_board | jq -c '[.obligations[]|select(.ticket=="app/01")][1]')
[ "$(printf '%s\n' "$second" | jq -r '.status')" = open ] || fail "the second build does not have its own open obligation: $second"
[ "$(pb_board | jq -r '[.obligations[]|select(.ticket=="app/01")]|map(.id)|unique|length')" = 2 ] || fail "the two builds share one obligation id"
[ "$(printf '%s\n' "$second" | jq -r '.cards|join(",")')" = app ] || fail "the second obligation does not name the cited card"
echo "second obligation is open: $second"
pb_open b2
pb_waitfor "the second obligation to close" sh -c "curl -s -X POST -H 'content-type: application/json' -d '{}' '$(pb_url)/api/board.list' | jq -e '[.result.obligations[]|select(.ticket==\"app/01\")][1].status==\"followed\"' >/dev/null"
b=$(pb_board)
printf '%s\n' "$b" | jq -c '[.obligations[]|select(.ticket=="app/01")][1]'
[ "$(printf '%s\n' "$b" | jq -r '[.obligations[]|select(.ticket=="app/01")][1].followed|join(",")')" = app ] || fail "the second obligation does not name the card it followed"
pb_waitfor "the run to end" pb_ended
t1=$(pb_api board.ticket '{"id":"app/01"}' | jq -c '.decisions')
echo "ticket 1 drawer: $t1"
[ "$(printf '%s\n' "$t1" | jq -r '.followed|join(",")')" = app ] || fail "the ticket does not show the card that the build followed"
# Ticket 2 exits with no decision and no record: its obligation stays open and the ticket shows that nothing was recorded.
o2=$(pb_board | jq -c '[.obligations[]|select(.ticket=="app/02")]')
echo "ticket 2 obligations: $o2"
[ "$(printf '%s\n' "$o2" | jq -r 'length')" = 1 ] && [ "$(printf '%s\n' "$o2" | jq -r '.[0].status')" = open ] || fail "the obligation of ticket 2 is not open"
t2=$(pb_api board.ticket '{"id":"app/02"}' | jq -c '.decisions')
echo "ticket 2 drawer: $t2"
[ "$t2" = '{"started":true,"cards":[],"followed":[]}' ] || fail "the ticket does not show that nothing was recorded: $t2"
[ "$(pb_col app/02)" = done ] || fail "ticket 2 did not merge"
pb_records | jq -r 'select(.kind=="run")|[.code,.text]|join(" ")' 
echo PASS
