#!/bin/sh
# 13.2: a phrase that is not unique, or not spoken, writes nothing.
. "$(dirname "$0")/q13_lib.sh"
mklog grid sess2222 "3:spoken:person:We pick a grid." "7:spoken:person:the grid wins, and the grid is faster." "8:tool_result:agent:the log shows a database lock here"
ok add layout --title "Layout"
run quote layout grid "grid"
[ "$RC" -ne 0 ] || fail "ambiguous quote exited 0"
has '2 messages'
run quote layout grid "the grid"
[ "$RC" -ne 0 ] || fail "repeated quote exited 0"
has '2 times in message 7'
run quote layout grid "database lock"
[ "$RC" -ne 0 ] || fail "tool quote exited 0"
has 'no exact match'
ok show layout
hasnt 'ex1'
run show layout:ex1
[ "$RC" -ne 0 ] || fail "an excerpt exists under layout"
