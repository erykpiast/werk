#!/bin/sh
. "$(dirname "$0")/mapcli_lib.sh"
newproj p; cd "$SCRATCH/p"
dcard session what
ocard session-ttl session
dcard login what session "login needs a session"
amend session "changed why"
ok stale; has "stale #login"
ok show login; BEFORE=$OUT
ok remove session --actor you
ok removed
has "#session"; has "#session-ttl"
ok show login
hasnt "STALE"; hasnt "#session"
ok stale; hasnt "login"; has "nothing is marked"
ok restore session --actor you
ok show session
has "session-opt"; has "Option of session"
ok show session-ttl; has "parent: #session"
ok show login
[ "$OUT" = "$BEFORE" ] || fail "login differs after restore"
has "#login --depends_on--> #session"; has "login needs a session"; has "STALE from #session, amended"
ok stale; has "stale #login"
ok removed; has "nothing is removed"
echo PASS
