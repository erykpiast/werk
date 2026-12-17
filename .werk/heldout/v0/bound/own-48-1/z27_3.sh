#!/bin/sh
# 27.3: find refuses an id that is not in the map.
. "$(dirname "$0")/z27_lib.sh"
card real "A real card" what
no find nosuchcard
has "no card #nosuchcard in the map"
[ "$(echo "$OUT" | grep -c '^#')" -eq 0 ] || fail "a card is listed"
no find real/extra
has "in the map"
has "#real/extra"
[ "$(echo "$OUT" | grep -c '^#')" -eq 0 ] || fail "a card is listed for the extra path part"
echo ok
