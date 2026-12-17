#!/bin/sh
# 38.3: a real conflict fails the pass, the next pass resolves it, and that ticket merges before another waiting ticket.
. "$(dirname "$0")/pipeb_lib.sh"
pb_init
SLOW="$SCRATCH/slow"
# The check is slow only in the merge queue's tree and only while the marker file exists, so a merge can be held while others wait.
pb_target "test=case \"\$\$(pwd)\" in *werk-merge-*) if [ -f $SLOW ]; then sleep 10; fi;; esac"
printf 'value=0\nother\n' >"$TARGET/shared.txt"; tg add -A; tg commit -q -m "a shared file"
pb_ticket 01-one.md "One" "mod one" "" app test
pb_ticket 02-two.md "Two" "mod two" "" app test
pb_ticket 03-three.md "Three" "mod three" "" app test
pb_ticket 04-four.md "Four" "mod four" "" app test
pb_set_target
pb_builder_script '
case "$T" in
  app-01) gate app-01; printf "value=1\nother\n" >shared.txt;;
  app-02)
    if [ "$P" = 1 ]; then gate app-02; printf "value=2\nother\n" >shared.txt
    else
      { git rev-parse --abbrev-ref HEAD; git rev-parse -q --verify MERGE_HEAD >/dev/null && echo merge-open; git diff --name-only --diff-filter=U; } >"$X/t2p2.state" 2>&1
      gate app-02-p2; printf "value=resolved\nother\n" >shared.txt
    fi;;
  app-03) gate app-03; echo c >c.txt;;
  app-04) gate app-04; echo d >d.txt;;
esac'
pb_builders 14
ok ticket place app
ok run app
waitfor() { what=$1; shift; n=0; while ! "$@" >/dev/null 2>&1; do n=$((n + 1)); [ $n -le 1200 ] || fail "timed out: $what ($(pb_board | jq -c '[.tickets[]|[.id,.column,.passes]]'))"; sleep 0.1; done; }
col_is() { [ "$(pb_col "$1")" = "$2" ]; }
waitfor "01 02 03 building" sh -c '[ "$(curl -s -X POST -H "content-type: application/json" -d "{}" '"$(pb_url)"'/api/board.list | jq "[.result.tickets[]|select(.column==\"building\")]|length")" = 3 ]'
# a. ticket 1 merges first; ticket 4 starts in the slot it frees.
pb_open app-01
waitfor "ticket 1 done" col_is app/01 done
waitfor "ticket 4 building" col_is app/04 building
# b. the merge of ticket 3 is held for ten seconds by the check.
: >"$SLOW"
pb_open app-03
waitfor "ticket 3 merging" col_is app/03 merging
# c. ticket 4 turns green and waits behind ticket 3.
pb_open app-04
waitfor "ticket 4 merging" col_is app/04 merging
# d. ticket 2 builds on the old tip and meets the conflict with ticket 1.
pb_open app-02
waitfor "pass 2 of ticket 2 to start" test -f "$SCRATCH/t2p2.state"
echo "state of the worktree of ticket 2 at the start of pass 2:"; cat "$SCRATCH/t2p2.state"
grep -qx "werk-build/app-02" "$SCRATCH/t2p2.state" || fail "ticket 2 is not on its own branch"
grep -qx "merge-open" "$SCRATCH/t2p2.state" || fail "the merge is not open in the worktree of ticket 2"
grep -qx "shared.txt" "$SCRATCH/t2p2.state" || fail "shared.txt is not a conflicted file"
p1=$(pb_api pipeline.read | jq -r '.steps[]|select(.id=="app-02.b1.p1")|[.result,(.cause//""),(.gate//"")]|join(" ")')
echo "pass 1 of ticket 2: $p1"
case "$p1" in red*) ;; *) fail "pass 1 of ticket 2 is not red: $p1";; esac
pb_prompts builder | jq -r . | grep -F -q "conflict in shared.txt" || fail "no builder prompt names the conflict in shared.txt"
pb_prompts builder | jq -r . | grep -F -q "CONFLICT (content)" || fail "the builder prompt lacks the conflict output of git"
# ticket 2 resolves: it joins the merge queue while ticket 3 is still held.
pb_open app-02-p2
waitfor "ticket 2 merging" col_is app/02 merging
[ "$(pb_col app/03)" != done ] || echo "note: ticket 3 had merged before ticket 2 was queued (hold too short)"
rm -f "$SLOW"
n=0
while ! pb_ended; do n=$((n + 1)); [ $n -le 1800 ] || fail "run did not end"; sleep 0.1; done
pb_mainlog | head -6
order=$(pb_mainlog | head -4 | tr '\n' '|')
[ "$order" = "werk: merge app/04|werk: merge app/02|werk: merge app/03|werk: merge app/01|" ] || fail "merge order (newest first) is: $order"
pb_board | jq -c '[.tickets[]|[.id,.column,.passes,.builds]]'
[ "$(pb_board | jq -r '.tickets[]|select(.id=="app/02")|[.column,.passes]|join(",")')" = "done,2" ] || fail "ticket 2 is not done after two passes"
[ "$(tg show main:shared.txt | head -1)" = "value=resolved" ] || fail "main line has the wrong shared.txt"
echo PASS
