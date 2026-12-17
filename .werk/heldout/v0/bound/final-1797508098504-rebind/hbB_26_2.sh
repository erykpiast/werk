. "$(dirname "$0")/hbB_lib.sh"
q add Q --title "We charge per seat" --why "Seats are what customers grow." --parent what --who you >/dev/null || fail addQ
q add Q:opt0 --kind option --title "Flat fee" --why_not "Does not grow with use." >/dev/null || fail opt
q link Q:opt0 Q --type alternative_to >/dev/null || fail optlink
q kill Q --form revisit >/dev/null || fail killQ
q accept Q --actor you >/dev/null || fail acceptQ
q status Q decided >/dev/null
mk D "D builds on Q" "D takes seats from Q."
q link D Q --type depends_on --why "D takes seats from Q" >/dev/null || fail linkD
mk E "E builds on D" "E takes from D."
q link E D --type depends_on --why "E takes from D" >/dev/null || fail linkE
[ "$(q show Q | grep -c '^status: decided')" -eq 1 ] || fail "Q is not decided"
out=$(werk retitle Q "We charge per active seat" 2>&1); rc=$?
echo "$out"
[ $rc -ne 0 ] || fail "retitle was not refused"
has "$out" "propose" || fail "the refusal does not name propose"
werk propose Q --why "We charge per active seat, which is what grows." 2>&1 || fail "propose refused"
werk accept Q --actor you 2>&1 || fail "accept refused"
Qs=$(q show Q); echo "$Qs"
has "$Qs" "status: decided" || fail "Q is not decided"
Ds=$(q show D); echo "$Ds"
has "$Ds" "STALE from #Q, amended" || fail "D is not stale with the trace amended"
has "$Ds" "We charge per active seat, which is what grows." || fail "the trace does not hold the new why"
Es=$(q show E); echo "$Es"
has "$Es" "STALE" && fail "E is stale"
echo PASS
