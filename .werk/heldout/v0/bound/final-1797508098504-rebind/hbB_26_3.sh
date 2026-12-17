. "$(dirname "$0")/hbB_lib.sh"
mk C "A pass has a cap" "c" ""
mk S "Other" "s" ""
mk B "B counts passes" "b" ""
q link B C --type depends_on --why "A death counts against the cap" >/dev/null || fail link
werk propose B --depends-why 'C=A dead pass is free' 2>&1 || fail "propose refused"
shown=$(q show B); echo "$shown"
bad=0
has "$shown" "[-A death counts against the cap-]" || { echo "FAIL: old reason not wholly inside [- -]"; bad=1; }
has "$shown" "{+A dead pass is free+}" || { echo "FAIL: new reason not wholly inside {+ +}"; bad=1; }
werk accept B --actor you 2>&1 || fail "accept refused"
shown=$(q show B); echo "$shown"
printf '%s\n' "$shown" | grep -A1 -F "#B --depends_on--> #C" | grep -qF "A dead pass is free" || fail "the link does not carry the new reason"
out=$(werk propose B --depends-why 'S=whatever' 2>&1); rc=$?
echo "$out"
[ $rc -ne 0 ] || fail "a reason for a card that B does not depend on was not refused"
has "$out" "#C" || fail "the output does not list the current target C"
has "$(q show B)" "pending" && fail "B shows a pending change"
[ $bad -eq 0 ] || exit 1
echo PASS
