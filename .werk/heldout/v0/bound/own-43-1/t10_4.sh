#!/bin/sh
. "$(dirname "$0")/t10_lib.sh"
new_project p; serve_in "$SCRATCH/p"; cd "$SCRATCH/p"
card t "Seats are counted each month"
card w "We charge per seat"
ok edit w --who you --actor you
ok edit w --unchallenged "nothing else was weighed" --actor you
ok kill w --form revisit --actor you
ok link w t --type depends_on --why "The charge uses the seat count" --actor you
run status w decided --actor you
[ "$RC" -ne 0 ] || fail "w was decided while t is open"
has "^- basis:.*#t"
has "status t decided"
is_status w open
facts t
ok status t decided --actor you
ok status w decided --actor you
is_status w decided
