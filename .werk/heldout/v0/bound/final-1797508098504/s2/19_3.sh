#!/bin/sh
. "$(dirname "$0")/mapcli_lib.sh"
newproj p; cd "$SCRATCH/p"
dcard session what
ok remove session --actor you
w show session
[ "$RC" -ne 0 ] || fail "show of a removed card exited 0"
has "session"; has "removed"; has "werk restore session"
hasnt "Title of session"; hasnt "Why of session"; hasnt "status:"
echo PASS
