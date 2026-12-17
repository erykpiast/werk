#!/bin/sh
. "$(dirname "$0")/board_lib.sh"
newproj p; cd "$SCRATCH/p"
mkdir tk
mkticket A checkout "" 1 > tk/01-a.md
mkticket B checkout 1 2 > tk/02-b.md
w ticket check tk
[ "$RC" -eq 0 ] || fail "exit $RC"
printf '%s\n' "$OUT" | grep -iE 'stories' | grep -qiE 'skipped' || fail "no stories-skipped message"
printf '%s\n' "$OUT" | grep -qE 'ticket check: .*(0 fail|pass)' || fail "no count line"
echo PASS
