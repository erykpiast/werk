. "$(dirname "$0")/hbB_lib.sh"
q add layout --title "Layout" --why "A layout." >/dev/null || fail "add layout"
fill grid 3
chatline grid agent spoken "We pick a grid."
fill grid 3
chatline grid agent spoken "the grid wins, and the grid is faster."
chatline grid agent tool_result "database lock"
before=$(wc -l < .werk/log.jsonl)
o1=$(werk quote layout grid "grid" 2>&1); echo "$o1"
has "$o1" "2 messages" || fail "no 2 messages answer"
o2=$(werk quote layout grid "the grid" 2>&1); echo "$o2"
has "$o2" "2 times in message 7" || fail "no 2 times in message 7 answer"
o3=$(werk quote layout grid "database lock" 2>&1); echo "$o3"
has "$o3" "no exact match" || fail "no exact-match answer"
shown=$(q show layout)
has "$shown" "ex1" && fail "an excerpt shows under layout"
[ "$(wc -l < .werk/log.jsonl)" -eq "$before" ] || fail "the log changed"
echo PASS
