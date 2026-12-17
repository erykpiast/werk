. "$(dirname "$0")/hbB_lib.sh"
q() { werk "$@" 2>/dev/null; }
mkghost() { q add export-command --title "Export writes every order as one file" --why "Orders leave the shop as a file." >/dev/null || fail "add ghost"; }
mkghost
for n in one two three four five; do q say export-command $n >/dev/null || fail "say $n"; done
all=$(q inbox)
pos=$(printf '%s\n' "$all" | grep -B1 -x two | head -1 | awk '{print $1}')
[ -n "$pos" ] || fail "no position of note two in: $all"
out=$(q inbox --since "$pos" -n 2)
echo "$out"
[ "$(printf '%s\n' "$out" | grep -cE '^[0-9]+ +#')" -eq 2 ] || fail "not exactly two notes"
printf '%s\n' "$out" | grep -qx two || fail "two missing"
printf '%s\n' "$out" | grep -qx three || fail "three missing"
for n in one four five; do printf '%s\n' "$out" | grep -qx $n && fail "saw $n"; done
l2=$(printf '%s\n' "$out" | grep -nx two | cut -d: -f1); l3=$(printf '%s\n' "$out" | grep -nx three | cut -d: -f1)
[ "$l2" -lt "$l3" ] || fail "not oldest first"
echo PASS
