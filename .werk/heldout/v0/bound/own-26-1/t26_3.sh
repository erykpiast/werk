#!/bin/sh
# 26.3: no decided build rule: the instruction text is there, no list of titles.
. "$(dirname "$0")/t26_lib.sh"
nocopy
script "[[$INIT,$DONE]]"
serve
say_chat "hello" t1
wait_launches 1
p=$(prompt 1)
echo "$p" | grep -qF "$INSTR" || fail "instruction text missing"
echo "$p" | grep -qF "Build rules of this project" && fail "a build-rule list is present"
echo "$p" | grep -qE '^- #' && fail "a title line is present"
exit 0
