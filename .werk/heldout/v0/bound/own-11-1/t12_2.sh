#!/bin/sh
. "$(dirname "$0")/t12_lib.sh"
card c "A card" 
ok who c me
ok kill c --form manual --text "a test"
ok status c decided
ok show c
has "status: decided"
