#!/bin/sh
# Literal binding: B stays reopened (the step never decides B again) when the full confirm is typed.
. "$(dirname "$0")/mapcli_lib.sh"
newproj p; cd "$SCRATCH/p"
dcard A what
dcard D what
dcard B what A "B takes seats from A"
dcard C what B "C bills what B counts"
ok link C D --type depends_on --why "C takes the tax rule from D" --actor you
ok reopen B --why "Seat count is dropped." --actor you
ok stale C; has "stale #C"
w rederive C --confirm B --actor you
[ "$RC" -ne 0 ] || fail "confirm with B only was accepted"
has "#C"; has "#D"; has "C takes the tax rule from D"
has "werk rederive C --confirm B,D"
ok stale C; has "stale #C"
w rederive C --confirm B,D --actor you
[ "$RC" -eq 0 ] || FAILS="$FAILS
  werk rederive C --confirm B,D exited $RC: $OUT"
w stale C
printf '%s\n' "$OUT" | grep -qF "stale #C" && FAILS="$FAILS
  stale C still lists C after the full confirm"
w rederive C --actor you
[ "$RC" -eq 0 ] || FAILS="$FAILS
  werk rederive C (no mark) exited $RC"
finish
