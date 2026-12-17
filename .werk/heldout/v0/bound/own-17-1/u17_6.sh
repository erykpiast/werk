#!/bin/sh
# 17.6: a folder that does not exist cannot be read: a message and exit 2.
. "$(dirname "$0")/u_lib.sh"
w ticket check nowhere
[ "$RC" -eq 2 ] || fail "exit $RC, want 2"
echo "$OUT" | grep -iE 'no folder|cannot read|could not' >/dev/null || fail "no message that the folder cannot be read"
echo ok
