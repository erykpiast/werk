#!/bin/sh
. "$(dirname "$0")/h03_lib.sh"
out=$(make lint 2>&1); rc=$?
echo "$out"
[ $rc -eq 0 ] || fail "make lint exit $rc"
echo "$out" | grep -E -- ' -> .*: ' >/dev/null && fail "a violation line was printed"
exit 0
