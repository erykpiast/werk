#!/bin/sh
. "$(dirname "$0")/t06_lib.sh"
ok add x --title "We charge per seat"
ok add o --kind option --title "Per seat" --why_not "Per-seat billing was too costly to count"
ok link o x --type alternative_to
ok add s --kind source --title "Seat survey" --finding "Most customers have under ten seats"
ok show o
has "proposed"
has "Per-seat billing was too costly to count"
ok show s
has "proposed"
has "Most customers have under ten seats"
no link o x --type refines
no add p --parent s --title "Child of source"
