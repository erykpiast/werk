#!/bin/sh
. "$(dirname "$0")/hbF_lib.sh"
. "$HERE/hbF_map.sh"
cd "$WORK"
mk s "We bill per seat" what; fin s
mk i "The invoice shows the seat count" what
werk link i s --type depends_on --why "Counts seats" --actor agent >/dev/null || fail "link i s"
fin i
werk reopen s --reason invalidated --why "Charging moves to usage." --actor you >/dev/null || fail "reopen s"
werk say i "Check the seat count with finance" --actor you >/dev/null || fail "say"
werk show i
cd "$ROOT"
runF hbF_28.ts 28.4
