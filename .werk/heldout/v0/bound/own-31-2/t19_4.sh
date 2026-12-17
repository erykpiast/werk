#!/bin/sh
# 19.4: argument and name errors.
. "$(dirname "$0")/t19_lib.sh"
say person spoken "a"
card x "Card x"
OUT=$(werk quote x chat a --text a 2>&1); rc=$?; echo "$OUT"
[ $rc -eq 2 ] || fail "exit $rc, wanted 2"
ok show x; lacks "ex0"
no recall "../x"; has "not a conversation name"
echo ok
