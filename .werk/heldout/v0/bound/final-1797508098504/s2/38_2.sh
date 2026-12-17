#!/bin/sh
# 38.2: two branches that each add a line to the end of the same list merge with both lines and no rebuild.
. "$(dirname "$0")/pipeb_lib.sh"
pb_init
pb_target test=true
printf 'base1\nbase2\n' >"$TARGET/list.txt"; tg add -A; tg commit -q -m "a list"
pb_ticket 01-one.md "One" "module one" "" app test
pb_ticket 02-two.md "Two" "module two" "" app test
pb_set_target
pb_builder_script 'gate "$T"; case "$T" in app-01) echo "line of one" >>list.txt;; app-02) echo "line of two" >>list.txt;; esac'
pb_builders 12
ok ticket place app
ok run app
n=0
while [ "$(pb_board | jq '[.tickets[]|select(.column=="building")]|length')" != 2 ]; do n=$((n + 1)); [ $n -le 600 ] || fail "two tickets did not build at once"; sleep 0.1; done
pb_open app-01
n=0
while [ "$(pb_col app/01)" != done ]; do n=$((n + 1)); [ $n -le 900 ] || fail "ticket 1 did not merge"; sleep 0.1; done
[ "$(pb_col app/02)" = building ] || fail "ticket 2 is $(pb_col app/02) while ticket 1 is done"
# The list of the main line now holds the line of ticket 1; ticket 2 still builds on the older tip.
tg show main:list.txt | grep -qx "line of one" || fail "main line lacks the line of ticket 1"
pb_open app-02
n=0
while ! pb_ended; do n=$((n + 1)); [ $n -le 900 ] || fail "run did not end"; sleep 0.1; done
b=$(pb_board)
printf "%s\n" "$b" | jq -c '[.tickets[]|[.id,.column,.passes,.builds]]'
[ "$(printf "%s\n" "$b" | jq -c '[.tickets[]|[.id,.column,.passes,.builds]]')" = '[["app/01","done",1,1],["app/02","done",1,1]]' ] || fail "tickets are not both done in one pass each"
got=$(tg show main:list.txt | tr '\n' '|')
[ "$got" = "base1|base2|line of one|line of two|" ] || fail "list on the main line is: $got"
[ "$(pb_prompts builder | wc -l | tr -d ' ')" = 2 ] || fail "builder launched $(pb_prompts builder | wc -l) times, not twice"
# No pass of ticket 2 failed with a conflict.
pb_api pipeline.read | jq -r '.steps[]|select(.kind=="pass")|[.id,.result,(.cause//"")]|join(" ")'
pb_api pipeline.read | jq -e '[.steps[]|select(.kind=="pass" and .result=="red")]|length==0' >/dev/null || fail "a pass was red"
ok ticket list
has "done (2)"
echo PASS
