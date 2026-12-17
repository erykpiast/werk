. "$(dirname "$0")/hbB_lib.sh"
q() { werk "$@" 2>/dev/null; }
mkghost() { q add export-command --title "Export writes every order as one file" --why "Orders leave the shop as a file." >/dev/null || fail "add ghost"; }
mkghost
q say export-command "Say what the export writes." >/dev/null || fail "say refused"
out=$(q inbox)
echo "$out"
has "$out" "Say what the export writes." || fail "note missing"
printf '%s\n' "$out" | grep -qE '^[0-9]+ +#export-command +(agent|you|person)' || fail "no position, card id and actor on the note line"
has "$out" "earlier words" && fail "note has a label about earlier words"
echo PASS
