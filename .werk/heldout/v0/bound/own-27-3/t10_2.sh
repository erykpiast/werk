#!/bin/sh
. "$(dirname "$0")/t10_lib.sh"
new_project p; serve_in "$SCRATCH/p"; cd "$SCRATCH/p"
decided_card billing "Billing"
card y "Seats are counted"
ok link y billing --type depends_on --why "Counting follows billing" --actor you
ok edit y --who me --actor you
ok kill y --form revisit --actor you
ok status y decided --actor you
is_status y decided
hasnt "unchallenged"
hasnt "option"
