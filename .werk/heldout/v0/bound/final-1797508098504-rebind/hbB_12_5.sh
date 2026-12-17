. "$(dirname "$0")/hbB_lib.sh"
q() { werk "$@" 2>/dev/null; }
mkghost() { q add export-command --title "Export writes every order as one file" --why "Orders leave the shop as a file." >/dev/null || fail "add ghost"; }
mkghost
q say export-command "Say what the export writes." >/dev/null || fail say
out=$(werk inboxes 2>&1); rc=$?
echo "$out" | head -3
[ $rc -ne 0 ] || fail "inboxes succeeded"
has "$out" "no verb inboxes" || fail "no unknown-command message"
has "$out" "Say what the export writes." && fail "notes shown"
echo PASS
