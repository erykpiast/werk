#!/bin/sh
. "$(dirname "$0")/k08_lib.sh"
plan werk/01 "Old title"; plan werk/02 "Done title"
mv_ werk/02 building trigger; mv_ werk/02 merging builder-loop; mv_ werk/02 done merge-loop
n=$(grep -c . "$BOARD")
ev board:planned ',"id":"werk/01","title":"New title","blockedBy":[]'
ev board:planned ',"id":"werk/02","title":"Other title","blockedBy":[]'
out=$(werk ticket list); rc=$?
echo "$out"
[ $rc -eq 0 ] || fail "list exit $rc"
echo "$out" | sed -n '/^ready/,/^building/p' | grep -q 'werk/01  New title' || fail "werk/01 not New title in ready"
echo "$out" | sed -n '/^done/,/^archived/p' | grep -q 'werk/02  Done title' || fail "werk/02 not its old title in done"
echo "$out" | grep -q "line $((n + 2)): board:planned werk/02" || fail "set-aside line for werk/02 not named"
exit 0
