#!/bin/sh
. "$(dirname "$0")/k08_lib.sh"
plan werk/04 "Fourth"
out=$(werk ticket move werk/04 blocked --reason "waits on the API key"); rc=$?
echo "$out"
[ $rc -eq 0 ] || fail "move exit $rc"
echo "$out" | grep -qx "werk/04 is in blocked" || fail "move line missing"
out=$(werk ticket archive werk/04 --reason "plan changed"); rc=$?
echo "$out"
echo "$out" | grep -qx "werk/04 archived from blocked" || fail "archive line missing"
out=$(werk ticket list); echo "$out"
echo "$out" | grep -n . >/dev/null
arch=$(echo "$out" | grep -n '^archived' | cut -d: -f1)
[ -n "$arch" ] || fail "no archived section"
last_col=$(echo "$out" | grep -n '^done' | cut -d: -f1)
[ "$arch" -gt "$last_col" ] || fail "archived does not come after every column"
line=$(echo "$out" | sed -n "$((arch + 1)),\$p" | grep 'werk/04')
[ -n "$line" ] || fail "werk/04 not on an archived line"
echo "$line" | grep -q 'plan changed' || fail "reason missing on archived line"
echo "$line" | grep -q 'agent' || fail "archiver missing on archived line"
out=$(werk ticket restore werk/04 --reason "needed again"); rc=$?
echo "$out"
[ $rc -eq 0 ] || fail "restore exit $rc"
echo "$out" | grep 'werk/04' | grep -q 'blocked' || fail "restore line does not say werk/04 is in blocked"
out=$(werk ticket list); echo "$out"
blk=$(echo "$out" | sed -n '/^blocked/,/^ready/p')
echo "$blk" | grep -q 'werk/04' || fail "werk/04 not in blocked column"
echo "$out" | grep -q '^archived (0)' || fail "archived section not empty"
echo "$out" | sed -n '/^archived/,$p' | grep -q 'werk/04' && fail "werk/04 still on an archived line"
exit 0
