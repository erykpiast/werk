. "$(dirname "$0")/hbB_lib.sh"
mk L "L is a card" "l" ""
q remove L --actor agent >/dev/null || fail "remove L"
has "$(q show L)" "pending: removal" || fail "L has no pending removal"
out=$(werk propose nope --why "A new why." 2>&1); rc=$?
echo "$out"
[ $rc -ne 0 ] || fail "a missing card was not refused"
has "$out" "no node #nope" || fail "no not-found message"
for id in what how L; do has "$(q show $id)" "pending" && [ $id != L ] && fail "pending change on $id"; done
out=$(werk propose L --why "A new why." 2>&1); rc=$?
echo "$out"
[ $rc -ne 0 ] || fail "propose on L was not refused"
has "$out" "#L already has a pending change" || fail "no already-pending message"
has "$(q show L)" "pending: removal" || fail "L lost its pending removal"
echo PASS
