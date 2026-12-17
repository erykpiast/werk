#!/bin/sh
. "$(dirname "$0")/mapcli_lib.sh"
newproj p; cd "$SCRATCH/p"
TODAY=$(date +%Y-%m-%d)
dcard A what
dcard B what A "B charges what A says"
dcard C what B "C bills what B counts"
ok reopen A --why "Charging moves to usage." --actor you
ok stale
has "stale #B"; has "#A"; has "invalidated"; has "$TODAY"; shas "B charges what A says"
hasnt "#C"
ocard N what
ok link N A --type depends_on --why "N builds on A" --actor you
ok stale
has "stale #B"; hasnt "stale #N"; hasnt "paused #N"; hasnt "stale #C"; hasnt "paused #C"
has "waiting #N"; has "#A"
ok stale B --kind stale
has "#B"; hasnt "#N"; hasnt "#C"
finish
