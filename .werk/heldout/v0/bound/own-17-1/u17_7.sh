#!/bin/sh
# 17.7: a subtree with no ticket folder is refused with a message, and the board stays empty.
. "$(dirname "$0")/u_lib.sh"
decided_card checkout
w ticket place checkout/extra
echo "$OUT" | grep -iE 'no ticket folder' >/dev/null || fail "no message that the subtree has no ticket folder"
ok ticket list
echo "$OUT" | grep -F 'checkout/' && fail "a ticket is on the board"
echo ok
