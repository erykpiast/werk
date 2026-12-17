#!/bin/sh
# 38.5: archiving a building ticket ends its build and nothing of it merges; the other ticket builds on and merges.
. "$(dirname "$0")/pipeb_lib.sh"
pb_init
pb_target test=true
pb_ticket 01-a.md "Ticket A" "mod a" "" app test
pb_ticket 02-b.md "Ticket B" "mod b" "" app test
pb_set_target
# Each builder writes its file first and then waits for its gate, so A is mid-pass with work in its tree.
pb_builder_script 'case "$T" in app-01) echo a >a.txt; echo started >"$X/a.started"; gate app-01;; app-02) echo b >b.txt; echo started >"$X/b.started"; gate app-02;; esac'
pb_builders 10
ok ticket place app
ok run app
waitfor() { what=$1; shift; n=0; while ! "$@" >/dev/null 2>&1; do n=$((n + 1)); [ $n -le 600 ] || fail "timed out: $what ($(pb_board | jq -c '[.tickets[]|[.id,.column]]'))"; sleep 0.1; done; }
waitfor "both builders mid-pass" sh -c "[ -f '$SCRATCH/a.started' ] && [ -f '$SCRATCH/b.started' ]"
[ "$(pb_col app/01)" = building ] && [ "$(pb_col app/02)" = building ] || fail "A and B are not both building"
pb_board | jq -e '.pulsing|index("app/01")!=null' >/dev/null || fail "A does not pulse while its pass runs"
ok ticket archive app/01 --reason "not needed any more"
t0=$(date +%s)
waitfor "the build of A to end" sh -c "! curl -s -X POST -H 'content-type: application/json' -d '{}' '$(pb_url)/api/board.list' | jq -e '.result.pulsing|index(\"app/01\")!=null' >/dev/null"
t1=$(date +%s)
echo "the build of A ended $((t1 - t0)) seconds after the archive"
[ $((t1 - t0)) -le 10 ] || fail "the build of A took $((t1 - t0)) seconds to end"
b=$(pb_board)
printf '%s\n' "$b" | jq -c '.tickets[]|select(.id=="app/01")|{column,archived,session}'
[ "$(printf '%s\n' "$b" | jq -r '.tickets[]|select(.id=="app/01")|.archived.reason')" = "not needed any more" ] || fail "A is not archived with its reason"
ok ticket list
has "archived (1)"
has "not needed any more"
# Nothing of A is on the main line; its branch is still there; it never entered merging.
pb_mainlog | grep -F "app/01" && fail "the main line has a commit of ticket A"
tg ls-tree -r --name-only main | grep -qx "a.txt" && fail "a.txt of ticket A is on the main line"
tg branch --list werk-build/app-01 | grep -q app-01 || fail "the branch of A is gone"
grep -h '"board:moved"' "$PROJ/.werk/board.jsonl" | jq -r 'select(.id=="app/01")|.to' | grep -qx merging && fail "A entered merging"
[ "$(pb_col app/02)" = building ] || fail "B is not building: $(pb_col app/02)"
# B builds on and merges.
pb_open app-02
n=0
while ! pb_ended; do n=$((n + 1)); [ $n -le 900 ] || fail "run did not end"; sleep 0.1; done
[ "$(pb_col app/02)" = done ] || fail "B is $(pb_col app/02), not done"
pb_mainlog | head -2
[ "$(pb_mainlog | head -1)" = "werk: merge app/02" ] || fail "main line tip is not the merge of B"
pb_mainlog | grep -F "app/01" && fail "the main line has a commit of ticket A at the end"
tg branch --list werk-build/app-01 | grep -q app-01 || fail "the branch of A is gone at the end"
grep -h '"board:moved"' "$PROJ/.werk/board.jsonl" | jq -r 'select(.id=="app/01")|.to' | grep -qx merging && fail "A entered merging"
echo PASS
