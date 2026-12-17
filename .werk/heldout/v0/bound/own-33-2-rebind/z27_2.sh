#!/bin/sh
# 27.2: find with no id reads each tree of the map.
# A card carries a mark only while it is decided, so the stale card is a decided one, next to an open card in the same tree.
. "$(dirname "$0")/z27_lib.sh"
card alpha "Alpha open card" what
card beta "Beta open card" how
decided basis "Basis"
decided gamma "Gamma stale card" how
ok link gamma basis --type depends_on --why "gamma takes from basis"
ok reopen basis --reason invalidated --why "gamma must be read again"
ok show gamma
has "STALE"
ok find
hasre "^#alpha +open +Alpha open card"
hasre "^#beta +open +Beta open card"
absent "Gamma stale card"
echo ok
