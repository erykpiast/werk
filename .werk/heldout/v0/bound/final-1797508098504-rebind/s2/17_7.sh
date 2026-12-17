#!/bin/sh
. "$(dirname "$0")/board_lib.sh"
newproj p; cd "$SCRATCH/p"
subtree_project checkout
mkticket One checkout "" 1 > "$TD/01-a.md"
[ ! -e ".werk/plan/checkout/extra" ] || fail "seed"
w ticket place checkout/extra
[ "$RC" -ne 0 ] || fail "place succeeded"
MSG="$OUT"
ok ticket list; hasnt "checkout/"; hasnt "extra/"; has "ready (0)"; has "blocked (0)"
OUT="$MSG"
printf '%s\n' "$OUT" | grep -qiE "no ticket folder" || fail "message is not 'no ticket folder': $OUT"
echo PASS
