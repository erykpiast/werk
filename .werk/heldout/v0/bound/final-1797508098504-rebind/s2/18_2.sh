#!/bin/sh
. "$(dirname "$0")/mapcli_lib.sh"
newproj p; cd "$SCRATCH/p"
dcard P what
dcard M what P "M builds on P"
dcard Q what M "Q builds on M"
ok reopen P --reason postponed --why "Not this quarter." --actor you
ok show P; has "status: open"
ok stale; has "from #P, postponed"
ok stale --kind paused
has "paused #M"; has "paused #Q"; has "#P"
hasnt "stale #"
printf '%s\n' "$OUT" | grep -A3 "paused #Q" | grep -q "#M" || fail "trace of Q does not name M"
printf '%s\n' "$OUT" | grep -A3 "paused #Q" | grep -q "depends_on" || fail "trace of Q lacks depends_on"
ok stale Q; has "#M"; has "depends_on"
ok stale --kind stale; hasnt "#M"; hasnt "#Q"
ok status P decided --actor you
ok stale
hasnt "#M"; hasnt "#Q"; has "nothing is marked"
echo PASS
