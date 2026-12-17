#!/bin/sh
. "$(dirname "$0")/h03_lib.sh"
newpkg core/map/exp "@werk/exp" ', "werk": { "experimental": true }' "export const exp = 1"
newpkg core/map/user "@werk/user" ', "dependencies": { "@werk/exp": "workspace:*" }' "import { exp } from '@werk/exp'
export const user = exp"
settle
out=$(make lint 2>&1); rc=$?
echo "$out"
[ $rc -ne 0 ] || fail "make lint exited 0"
echo "$out" | grep -F "@werk/user" | grep -F "@werk/exp" | grep -iF "no package depends on an experimental package" >/dev/null || fail "no line with both packages and rule 'no package depends on an experimental package'"
