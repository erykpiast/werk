. "$(dirname "$0")/hbB_lib.sh"
q add bill --title "Bill" --why "Seats are billed." >/dev/null || fail "add bill"
fill pricing 12
chatline pricing person spoken "seats are the unit we bill"
out=$(werk quote bill pricing "unit we bill" 2>&1) || fail "quote refused: $out"
echo "$out"
has "$out" "bill:ex1" || fail "no excerpt id"
has "$out" "message 12" || fail "no message position 12"
has "$out" "span 14 to 26" || fail "no span 14 to 26"
shown=$(q show bill:ex1); echo "$shown"
has "$shown" "unit we bill" || fail "excerpt words missing"
has "$shown" "(proposed)" || fail "excerpt is not a ghost"
bill=$(q show bill); echo "$bill"
has "$bill" "#bill --supported_by--> #bill:ex1 (held)" || fail "the link is not held"
printf '%s\n' "$bill" | grep -E 'bill:ex1' | grep -qiE '(^|[^a-z])open' && fail "bill shows an open card from the excerpt"
a=$(werk accept bill --actor you 2>&1) || fail "accept refused: $a"
has "$a" "#bill:ex1" || fail "accept did not take the excerpt: $a"
shown=$(q show bill:ex1)
has "$shown" "(proposed)" && fail "excerpt is still a ghost"
bill=$(q show bill)
has "$bill" "#bill --supported_by--> #bill:ex1" || fail "bill does not cite the excerpt"
has "$bill" "(held)" && fail "link still held"
echo PASS
