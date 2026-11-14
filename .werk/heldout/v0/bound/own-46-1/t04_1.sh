#!/bin/sh
. "$(dirname "$0")/t04_lib.sh"
rm -rf "$WORK/.werk"
find "$WORK" | sort > "$WORK/../before.$$"
out=$(werk show what 2>&1); rc=$?
echo "$out"
[ $rc -eq 1 ] || fail "exit $rc, want 1"
echo "$out" | grep -i "no map" >/dev/null || fail "no 'no map' error"
find "$WORK" | sort > "$WORK/../after.$$"
cmp -s "$WORK/../before.$$" "$WORK/../after.$$"; same=$?
rm -f "$WORK/../before.$$" "$WORK/../after.$$"
[ $same -eq 0 ] || fail "files were created"
[ ! -e "$WORK/.werk" ] || fail ".werk created"
