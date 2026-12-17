#!/bin/sh
. "$(dirname "$0")/k08_lib.sh"
S=$(mktemp -d); trap 'rm -rf "$S"; cleanup' EXIT
git init -q -b main "$S/empty"
git init -q -b main "$S/repo"; mkdir "$S/repo/pkg"
git init -q -b trunk "$S/trunk"
(cd "$S/trunk" && git -c user.name=t -c user.email=t@t commit -q --allow-empty -m init)
: >"$S/file"
out=$(werk target "$S/empty" 2>&1); rc=$?
echo "$out"
[ $rc -eq 0 ] || fail "target on the empty repository exit $rc"
werk target | grep -q "$S/empty" || fail "target with no path does not print the path"
out=$(werk target "$S/repo/pkg" 2>&1); rc=$?
echo "$out"
[ $rc -ne 0 ] || fail "subfolder accepted"
echo "$out" | grep -qi 'top folder' || fail "no top folder refusal"
out=$(werk target "$S/trunk" 2>&1); rc=$?
echo "$out"
[ $rc -ne 0 ] || fail "trunk repository accepted"
echo "$out" | grep -qi 'no main line' || fail "no main line refusal"
out=$(werk target "$S/file" 2>&1); rc=$?
echo "$out"
[ $rc -ne 0 ] || fail "file accepted"
echo "$out" | grep -qi 'not a folder' || fail "no not-a-folder refusal"
werk target | grep -q "$S/empty" || fail "target changed after refusals"
exit 0
