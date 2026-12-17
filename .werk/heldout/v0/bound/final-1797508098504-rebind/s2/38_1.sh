#!/bin/sh
# 38.1: three tickets with distinct modules build at once, a fourth that shares one waits, then builds after ticket 1 merges.
. "$(dirname "$0")/pipeb_lib.sh"
pb_init
pb_target test=true
pb_ticket 01-map.md "Map view" "map view" "" app test
pb_ticket 02-log.md "Decision log" "decision log" "" app test
pb_ticket 03-chat.md "Chat pane" "chat pane" "" app test
pb_ticket 04-board.md "Board log" " Map View , board log" "" app test
pb_set_target
pb_builder_script 'gate "$T"; printf "%s\n" "$T" >"$T.txt"'
pb_builders 12
ok ticket place app
ok ticket list
has "ready (4)"
ok run app
has "run app.r1 started"
n=0
while [ "$(pb_board | jq '[.tickets[]|select(.column=="building")]|length')" != 3 ]; do
  n=$((n + 1)); [ $n -le 600 ] || fail "three tickets did not build at once: $(pb_board | jq -c '[.tickets[]|[.id,.column]]')"; sleep 0.1
done
ok ticket list
has "building (3)"
has "ready (1)"
b=$(pb_board)
for id in app/01 app/02 app/03; do [ "$(printf "%s\n" "$b" | jq -r --arg i $id '.tickets[]|select(.id==$i)|.column')" = building ] || fail "$id is not building"; done
[ "$(printf "%s\n" "$b" | jq -r '.tickets[]|select(.id=="app/04")|.column')" = ready ] || fail "ticket 4 is not ready while 1 builds"
echo "three building at once, ticket 4 ready"
# Ticket 1 merges: ticket 4 starts.
pb_open app-01
n=0
while [ "$(pb_col app/04)" != building ]; do n=$((n + 1)); [ $n -le 600 ] || fail "ticket 4 never moved to building: $(pb_col app/04)"; sleep 0.1; done
[ "$(pb_col app/01)" = done ] || fail "ticket 4 is building but ticket 1 is $(pb_col app/01), not done"
pb_open app-04
echo "ticket 4 moved on after ticket 1 merged"
pb_open app-02; pb_open app-03
n=0
while ! pb_ended; do n=$((n + 1)); [ $n -le 900 ] || fail "run did not end"; sleep 0.1; done
cols=$(pb_board | jq -r '[.tickets[]|.column]|join(",")')
[ "$cols" = "done,done,done,done" ] || fail "columns at the end: $cols"
ok ticket list
has "done (4)"
echo PASS
