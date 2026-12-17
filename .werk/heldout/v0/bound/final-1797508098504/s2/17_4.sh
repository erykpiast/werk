#!/bin/sh
. "$(dirname "$0")/board_lib.sh"
newproj p; cd "$SCRATCH/p"
subtree_project checkout
noac One checkout "" 1 > "$TD/01-a.md"
mkticket Two checkout "" 2 > "$TD/02-b.md"
mkticket Three checkout 9 3 > "$TD/03-c.md"
w ticket place checkout
[ "$RC" -eq 1 ] || fail "exit $RC, wanted 1"
printf '%s\n' "$OUT" | grep -qE '^01-a.md' || fail "no failure line for 01"
ok ticket list
hasnt "checkout/01"
in_col ready checkout/02 || fail "02 not ready"
in_col blocked checkout/03 || fail "03 not blocked"
printf '%s\n' "$OUT" | grep "checkout/03" | grep -qF "blocked-by" || fail "reason is not the blocked_by check"
echo PASS
