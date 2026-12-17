#!/bin/sh
# 13.3: recall with grep prints only the matching message, and no tool call or thinking text.
. "$(dirname "$0")/q13_lib.sh"
mklog pricing sess3333 "0:spoken:person:hello there" "1:spoken:agent:good morning" "2:spoken:person:Seats are what we bill" "3:tool_call:agent:Read {\"file\":\"a\"}" "4:spoken:agent:all done"
ok recall pricing --grep "seats"
has 'Seats are what we bill'
has '\[2\]'
for n in 0 1 3 4; do hasnt "\[$n\]"; done
hasnt 'hello there|good morning|all done|Read '
hasnt 'thinking'
