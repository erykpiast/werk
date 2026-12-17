#!/bin/sh
. "$(dirname "$0")/t10_lib.sh"
new_project p; serve_in "$SCRATCH/p"; cd "$SCRATCH/p"
decided_card billing "Billing"
decided_card plans "Plans"
ok add g --title "Plans are per seat" --why "Seats set the price" --parent billing --actor agent
ok link g plans --type depends_on --why "The plan sets the seat price" --actor agent
ok edit g --who you --actor agent
ok add g:opt0 --kind option --title "Flat plans" --why_not "They hide usage" --actor agent
ok link g:opt0 g --type alternative_to --actor agent
ok kill g --form revisit --actor agent
ok status g decided --actor agent
ok show g
has "^status: decided"
ok accept g --actor you
ok show g
has "^status: decided"
hasnt "proposed"
