#!/bin/sh
. "$(dirname "$0")/board_lib.sh"
newproj p; cd "$SCRATCH/p"
$BG planned werk/04 Four >> "$(bd)"
before=$(cat "$(bd)")
w ticket teleport werk/04
[ "$RC" -ne 0 ] || fail "exit 0"
has "teleport"; printf "%s\n" "$OUT" | grep -iE "teleport" | grep -qiE "unknown|no ticket operation|not a" || fail "message does not say teleport is unknown"
for s in list move archive restore; do has "$s"; done
[ "$(cat "$(bd)")" = "$before" ] || fail "board log changed"
ok ticket list; has "ready (1)"
echo PASS
