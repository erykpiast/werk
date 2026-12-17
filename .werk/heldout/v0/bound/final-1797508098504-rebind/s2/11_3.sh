#!/bin/sh
. "$(dirname "$0")/mapcli_lib.sh"
newproj p; cd "$SCRATCH/p"
dcard legacy-importer what
ok remove legacy-importer
ok show legacy-importer
has "removal"
ok removed; hasnt "legacy-importer"
w propose legacy-importer --title "A new title"
[ "$RC" -ne 0 ] || fail "proposal was accepted, expected refusal"
has "pending"
ok accept legacy-importer --actor you
ok removed; has "legacy-importer"
w show legacy-importer; [ "$RC" -ne 0 ] || fail "card still shown"
ok restore legacy-importer
ok show legacy-importer
hasnt "pending"; hasnt "removal"; has "status: decided"
ok removed; has "nothing is removed"
echo PASS
