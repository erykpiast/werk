#!/bin/sh
. "$(dirname "$0")/board_lib.sh"
newproj p; cd "$SCRATCH/p"
{ $BG planned werk/04 Four; $BG planned werk/05 Five; } >> "$(bd)"
inready() { ok ticket list; echo "$OUT" | awk '/^ready/{b=1;next} /^[a-z ]+ \(/{b=0} b&&/werk\/04/{f=1} END{exit !f}' || fail "werk/04 not in ready"; }
w ticket move werk/04 building --reason "start it"
[ "$RC" -eq 1 ] || fail "exit $RC, wanted 1"
has "only to blocked or ready"
inready
w ticket move werk/04 blocked --reason ""
[ "$RC" -eq 1 ] || [ "$RC" -eq 2 ] || fail "exit $RC, wanted 1 or 2"
printf '%s\n' "$OUT" | grep -qiE "reason" || fail "no reason rule printed"
has "needs a reason that is not empty"
inready
echo PASS
