#!/bin/sh
. "$(dirname "$0")/board_lib.sh"
newproj p; cd "$SCRATCH/p"
subtree_project checkout
mkticket One checkout "" 1 > "$TD/01-a.md"
mkticket Two checkout 1 2 > "$TD/02-b.md"
mkticket Three checkout "" 3 > "$TD/03-c.md"
ok ticket place checkout
ok ticket list; in_col ready checkout/01 || fail "seed 01"; in_col blocked checkout/02 || fail "seed 02"
mkticket "Renamed one" checkout "" 1 > "$TD/01-a.md"
ok ticket place checkout
ok ticket list
in_col ready "checkout/01  Renamed one" || fail "01 not ready with new title"
in_col blocked checkout/02 || fail "02 not still blocked"
# an archived ticket is not placed again; its number still counts as a blocker
ok ticket archive checkout/03 --reason "drop"
printf 'broken text\n' > "$TD/03-c.md"
mkticket Four checkout 3 3 > "$TD/04-d.md"
ok ticket place checkout
ok ticket list
in_col archived checkout/03 || fail "03 not archived"
in_col ready checkout/03 && fail "03 placed again"
hasnt "03-c.md"
in_col blocked checkout/04 || fail "04 not blocked on the archived 03"
printf '%s\n' "$OUT" | grep "checkout/04" | grep -qF "waits for checkout/03" || fail "04 does not wait for the archived 03"
printf '%s\n' "$OUT" | grep "checkout/04" | grep -qF "blocked-by" && fail "04 flagged as a missing blocker"
echo PASS
