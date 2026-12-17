. "$(dirname "$0")/hbB_lib.sh"
q() { werk "$@" 2>/dev/null; }
mkghost() { q add export-command --title "Export writes every order as one file" --why "Orders leave the shop as a file." >/dev/null || fail "add ghost"; }
out=$(werk say no-such-card "Hello." 2>&1); rc=$?
echo "$out"
[ $rc -ne 0 ] || fail "say succeeded"
has "$out" "no node #no-such-card in the map" || fail "no not-in-the-map message"
inbox=$(q inbox)
has "$inbox" "Hello." && fail "note shows in the inbox"
echo PASS
