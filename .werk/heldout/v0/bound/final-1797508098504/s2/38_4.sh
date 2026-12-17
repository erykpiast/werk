#!/bin/sh
# 38.4: a red check at the merge moves the main line and files a follow-up ticket.
. "$(dirname "$0")/pipeb_lib.sh"
# The subtree card is build-parallel itself, and build-tip-in is a child of it: the ticket cites both.
pb_init build-parallel "build-parallel build-tip-in"
pb_card build-tip-in "The main line tip goes into the branch before the checks"
MLOG="$SCRATCH/merge-runs"
# The check is red only in the merge queue's temporary tree, and every such run leaves one line.
pb_target "test=true" "lint=case \"\$\$(pwd)\" in *werk-merge-*) echo run >>$MLOG; echo 'lint: FORBID is missing'; exit 1;; esac"
pb_ticket 01-one.md "One" "mod one" "" "build-parallel, build-tip-in" lint
pb_set_target
pb_builder_script 'echo one >one.txt'
# Builder replies cost five dollars, so a run budget of one dollar stops the run before it builds the follow-up: the follow-up stays ready.
pb_script "$(pb_many "$(pb_reply "$(pb_run "sh $SCRATCH/b.sh")" "$(pb_result 5)")" 6)"
ok ticket place build-parallel
ok run build-parallel --budget 1 --wait
[ "$(pb_col build-parallel/01)" = done ] || fail "ticket 1 is $(pb_col build-parallel/01)"
runs=$(wc -l <"$MLOG" 2>/dev/null | tr -d ' ')
[ "$runs" = 1 ] || fail "the red check ran $runs times in the merge tree, not once"
subj=$(pb_mainlog | head -1)
[ "$subj" = "werk: merge build-parallel/01" ] || fail "main line tip is: $subj"
tg show main:one.txt >/dev/null || fail "main line lacks one.txt"
# The merge record: the board log has the move to done with the reason.
grep -h '"board:moved"' "$PROJ/.werk/board.jsonl" | jq -r 'select(.id=="build-parallel/01" and .to=="done")|.reason' | tee "$SCRATCH/reason"
grep -qF "make lint" "$SCRATCH/reason" || fail "the merge record does not name the red check"
pb_api board.ticket '{"id":"build-parallel/01"}' | jq -r '.. | strings' | grep -F "red checks" || echo "note: the ticket drawer has no text about red checks"
# The board shows one new ready ticket with no blockers.
b=$(pb_board)
printf "%s\n" "$b" | jq -c '[.tickets[]|[.id,.title,.column,.blockedBy]]'
[ "$(printf "%s\n" "$b" | jq '.tickets|length')" = 2 ] || fail "the board does not hold exactly two tickets"
[ "$(printf "%s\n" "$b" | jq -r '.tickets[1]|[.id,.column,(.blockedBy|length)]|join(",")')" = "build-parallel/02,ready,0" ] || fail "the new ticket is not build-parallel/02 in ready with no blockers"
ls "$TICKETS"
f=$(ls "$TICKETS" | grep '^02-' | head -1); [ -n "$f" ] || fail "no ticket file with number 02 in the subtree folder"
[ "$(ls "$TICKETS" | wc -l | tr -d ' ')" = 2 ] || fail "the subtree folder holds more than two ticket files"
cat "$TICKETS/$f"
sed -n 's/^cites: *//p' "$TICKETS/$f" | tr -d ' ' | grep -qx "build-parallel,build-tip-in" || fail "the new ticket cites: $(sed -n 's/^cites: *//p' "$TICKETS/$f")"
grep -qF "make lint" "$TICKETS/$f" || fail "the new ticket does not name make lint"
grep -qF "FORBID is missing" "$TICKETS/$f" || fail "the new ticket lacks the tail of the output"
sed -n '/^## Checks/,$p' "$TICKETS/$f" | grep -qF '`make lint`' || fail "make lint is not a check of the new ticket"
# The board shows the merged ticket as the source of the new ticket.
src=$(grep -h '"board:planned"' "$PROJ/.werk/board.jsonl" | jq -r 'select(.id=="build-parallel/02")|.source')
[ "$src" = "build-parallel/01" ] || fail "source of build-parallel/02 on the board is: $src"
echo PASS
