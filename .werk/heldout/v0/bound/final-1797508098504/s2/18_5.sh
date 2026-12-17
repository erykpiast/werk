#!/bin/sh
. "$(dirname "$0")/mapcli_lib.sh"
newproj p; cd "$SCRATCH/p"
dcard A what
ocard X what
w reopen A --reason cancelled --actor you
[ "$RC" -ne 0 ] || fail "reopen with reason cancelled succeeded"
has "cancelled"; has "postponed"; has "invalidated"; has "rejected"
ok show A; has "status: decided"
w reopen X --actor you
[ "$RC" -ne 0 ] || fail "reopen of an open card succeeded"
has "open"; has "reopen"
w stale NOPE
[ "$RC" -ne 0 ] || fail "stale NOPE exited 0"
has "NOPE"
w stale --kind sleeping
[ "$RC" -ne 0 ] || fail "stale --kind sleeping exited 0"
has "stale"; has "paused"; has "waiting"
echo PASS
