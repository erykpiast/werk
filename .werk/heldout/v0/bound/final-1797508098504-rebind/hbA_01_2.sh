#!/bin/sh
. "$(dirname "$0")/hbA_lib.sh"
mkdir "$SCR/plain"
cd "$SCR/plain"
out=$(werk show what 2>&1); rc=$?
echo "$out"
[ $rc -ne 0 ] || fail "show what succeeded with no map"
echo "$out" | grep -qi "no map at or above" || fail "the error does not say that no map exists at or above the folder"
[ ! -e "$SCR/plain/.werk" ] || fail "plain holds a map folder"
[ -z "$(ls -A "$SCR/plain")" ] || fail "plain is not empty: $(ls -A "$SCR/plain")"
echo PASS
