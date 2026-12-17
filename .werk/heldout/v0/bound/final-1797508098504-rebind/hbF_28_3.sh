#!/bin/sh
. "$(dirname "$0")/hbF_lib.sh"
. "$HERE/hbF_map.sh"
cd "$WORK"
mk app "The app" what; fin app
mk s "We bill per seat" what; fin s
mk i "The invoice shows the seat count" app
mk seat-col "The seat column" i
werk link i s --type depends_on --why "Counts seats" --actor agent >/dev/null || fail "link i s"
fin i
mk p "The invoice PDF has a seat column" what
werk link p i --type depends_on --why "Reads the seat count" --actor agent >/dev/null || fail "link p i"
werk show i
cd "$ROOT"
runF hbF_28.ts 28.3
