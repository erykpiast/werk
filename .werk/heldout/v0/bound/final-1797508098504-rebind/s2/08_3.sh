#!/bin/sh
. "$(dirname "$0")/board_lib.sh"
newproj p; cd "$SCRATCH/p"
{ $BG planned app/04 A; $BG planned werk/04 B; } >> "$(bd)"
ok ticket archive app/04 --reason r
ok ticket archive werk/04 --reason r
w ticket restore 04 --reason "back"
[ "$RC" -ne 0 ] || fail "restore succeeded"
has "more than one archived ticket"
ok ticket list
has "archived (2)"; has "archived (2)"; has "app/04"; has "werk/04"
hasnt "ready (1)"; hasnt "blocked (1)"
echo PASS
