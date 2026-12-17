#!/bin/sh
. "$(dirname "$0")/mapcli_lib.sh"
newproj p; cd "$SCRATCH/p"
TODAY=$(date +%Y-%m-%d)
dcard A what
dcard B what A "B takes the price from A"
dcard C what B "C takes the price from B"
ok link C A --type depends_on --why "C takes the unit from A" --actor you
ok reopen A --reason rejected --why "Per-seat pricing is out." --actor you
ok stale
has "stale #B"; has "stale #C"
LB=$(printf '%s\n' "$OUT" | grep -n "^stale #B" | cut -d: -f1)
LC=$(printf '%s\n' "$OUT" | grep -n "^stale #C" | cut -d: -f1)
[ "$LB" -lt "$LC" ] || fail "B is not before C (B line $LB, C line $LC)"
N=$(printf '%s\n' "$OUT" | grep -c .); [ "$N" -eq 4 ] || fail "expected 4 lines, got $N"
printf '%s\n' "$OUT" | sed -n "$((LB+1))p" | grep -qF "from #A, rejected, $TODAY" || fail "line 2 of B lacks origin A, rejected, date"
printf '%s\n' "$OUT" | sed -n "$((LC+1))p" | grep -qF "from #A, rejected, $TODAY" || fail "line 2 of C lacks origin A, rejected, date"
echo PASS
