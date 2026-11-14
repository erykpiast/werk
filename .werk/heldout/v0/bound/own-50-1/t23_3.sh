#!/bin/sh
# 23.3: the accept of an amend keeps Q decided and marks D stale as amended.
. "$(dirname "$0")/t23_lib.sh"
seatq q
card d "Card d"
ok link d q --type depends_on --why "d takes the price of q"
decide_it d
ok propose q --who me --why "The finance lead owns pricing."
accept q
ok show q
has "status: decided"
has "who: me"
lacks "pending change"
ok stale d
has "STALE from #q"
has "amended"
has "The finance lead owns pricing."
echo ok
