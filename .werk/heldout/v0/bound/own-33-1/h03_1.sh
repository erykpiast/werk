#!/bin/sh
. "$(dirname "$0")/h03_lib.sh"
newpkg core/map/feat "@werk/feat" ', "dependencies": { "@werk/store-file": "workspace:*" }' "import { FileLogStore } from '@werk/store-file'
export const probe = FileLogStore"
settle
out=$(make lint 2>&1); rc=$?
echo "$out"
[ $rc -ne 0 ] || fail "make lint exited 0"
echo "$out" | grep -F "@werk/feat" | grep -F "@werk/store-file" | grep -iF "features never import adapters" >/dev/null || fail "no line with feature, adapter and rule 'features never import adapters'"
