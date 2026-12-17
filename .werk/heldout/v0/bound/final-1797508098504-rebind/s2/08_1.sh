#!/bin/sh
. "$(dirname "$0")/board_lib.sh"
newproj p; cd "$SCRATCH/p"
$BG planned werk/04 "Four" >> "$(bd)"
ok ticket list; has "ready (1)"; has "werk/04"
ok ticket move werk/04 blocked --reason "waits on the API key"
printf '%s\n' "$OUT" | grep -qxF "werk/04 is in blocked" || fail "no line 'werk/04 is in blocked'"
ok ticket archive werk/04 --reason "plan changed"
printf '%s\n' "$OUT" | grep -qxF "werk/04 archived from blocked" || fail "no line 'werk/04 archived from blocked'"
ok ticket list
echo "$OUT" | awk '/^[a-z ]+ \([0-9]+\)/{n++; h[n]=$1} END{ if (h[n]!="archived") exit 1 }' || fail "archived is not the last section"
printf '%s\n' "$OUT" | grep -E "werk/04" | grep -qF "plan changed" || fail "no reason on archived line"
printf '%s\n' "$OUT" | grep -E "werk/04" | grep -qE "archived by [^ :]+" || fail "no actor on archived line"
ok ticket restore werk/04 --reason "needed again"
printf '%s\n' "$OUT" | grep -F "werk/04" | grep -qF "blocked" || fail "restore line does not say werk/04 is in blocked"
ok ticket list
has "blocked (1)"; has "archived (0)"
echo "$OUT" | awk '/^blocked/{b=1;next} /^[a-z ]+ \(/{b=0} b&&/werk\/04/{f=1} END{exit !f}' || fail "werk/04 not under blocked"
echo PASS
