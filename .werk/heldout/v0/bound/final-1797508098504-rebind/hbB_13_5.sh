. "$(dirname "$0")/hbB_lib.sh"
q add bill --title "Bill" --why "Seats are billed." >/dev/null || fail "add bill"
out=$(werk quote bill pricing/extra "unit we bill" 2>&1); rc=$?
echo "$out"
[ $rc -ne 0 ] || fail "quote succeeded"
has "$out" "conversation name" || fail "no conversation name message"
has "$(q show bill)" "ex1" && fail "an excerpt shows under bill"
out=$(werk recall nothing 2>&1); rc=$?
echo "$out"
[ $rc -ne 0 ] || fail "recall succeeded"
has "$out" 'no conversation' || fail "no no-conversation message"
has "$out" 'nothing' || fail "message does not name nothing"
echo PASS
