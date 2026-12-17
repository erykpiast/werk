#!/bin/sh
. "$(dirname "$0")/board_lib.sh"
newproj p; cd "$SCRATCH/p"
subtree_project checkout
mkticket One checkout "" 1 > "$TD/01-a.md"
mkticket Two checkout 1 2 > "$TD/02-b.md"
mkticket Three checkout "" 3 > "$TD/03-c.md"
ok ticket place checkout
ok ticket list
in_col ready checkout/01 || fail "01 not ready"
in_col blocked checkout/02 || fail "02 not blocked"
in_col ready checkout/03 || fail "03 not ready"
echo PASS
