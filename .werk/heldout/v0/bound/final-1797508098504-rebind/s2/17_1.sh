#!/bin/sh
. "$(dirname "$0")/board_lib.sh"
newproj p; cd "$SCRATCH/p"
mkdir tk
mkticket A checkout "" 1 > tk/01-a.md
noac B checkout "" 2 > tk/02-b.md
mkticket C checkout "" 3 > tk/03-c.md
grep -c "Acceptance" tk/02-b.md | grep -qx 0 || fail "seed: 02 still has acceptance"
w ticket check tk
[ "$RC" -eq 1 ] || fail "exit $RC, wanted 1"
printf '%s\n' "$OUT" | grep -c '^02-b.md' | grep -qx 1 || fail "not exactly one failure line starting with 02-b.md"
printf '%s\n' "$OUT" | grep -E '^[0-9]+-' | grep -vq '^02-b.md' && fail "failure line for another ticket"
last=$(printf '%s\n' "$OUT" | grep -n '^02-b.md' | head -1 | cut -d: -f1)
printf '%s\n' "$OUT" | tail -n +$((last+1)) | grep -qE 'ticket check: ' || fail "no count line after the failure"
w ticket check tk --spec "$SCRATCH/p/nope.md"
[ "$RC" -eq 2 ] || fail "exit $RC, wanted 2"
printf '%s\n' "$OUT" | grep -qE 'pass' && fail "a pass count is shown"
echo PASS
