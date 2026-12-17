#!/bin/sh
# 16.4: a confirm fails while the basis is open; reopen of an open card is refused.
. "$(dirname "$0")/t16_lib.sh"
decided a "A"
card b "B"
ok link b a --type depends_on --why "B from A"
decide_it b
ok reopen a --reason rejected --why "Seats are dropped."
ok stale
has "stale #b"
no rederive b --confirm a
has "#a"
ok stale
has "stale #b"
rc=0; OUT=$(werk reopen a 2>&1) || rc=$?
echo "$OUT"
[ "$rc" -eq 1 ] || fail "exit $rc, want 1"
