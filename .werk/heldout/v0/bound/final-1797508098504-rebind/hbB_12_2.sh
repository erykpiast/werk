. "$(dirname "$0")/hbB_lib.sh"
q() { werk "$@" 2>/dev/null; }
mkghost() { q add export-command --title "Export writes every order as one file" --why "Orders leave the shop as a file." >/dev/null || fail "add ghost"; }
mkghost
q say export-command "Say what the export writes." >/dev/null || fail say1
q discard export-command >/dev/null || fail discard
q add export-command --title "Export writes every order as one file" --why "Every order goes into one file." >/dev/null || fail "propose again"
q say export-command "Good, now name the file." >/dev/null || fail say2
out=$(q inbox)
echo "$out"
l1=$(printf '%s\n' "$out" | grep -n "Say what the export writes." | cut -d: -f1)
l2=$(printf '%s\n' "$out" | grep -n "Good, now name the file." | cut -d: -f1)
[ -n "$l1" ] && [ -n "$l2" ] || fail "a note is missing"
[ "$l1" -lt "$l2" ] || fail "older note is not first"
# the header line of each note is the line before its text
h1=$(printf '%s\n' "$out" | sed -n "$((l1-1))p"); h2=$(printf '%s\n' "$out" | sed -n "$((l2-1))p")
has "$h1" "earlier words" || fail "old note not labelled: $h1"
has "$h2" "earlier words" && fail "new note labelled: $h2"
echo PASS
