#!/bin/sh
# 16.5: a rederive of an unmarked card writes nothing.
. "$(dirname "$0")/t16_lib.sh"
decided e "E"
before=$(wc -l < "$LOG")
ok rederive e --confirm a
[ "$before" -eq "$(wc -l < "$LOG")" ] || fail "log grew"
ok stale
has "nothing is marked"
