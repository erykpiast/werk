#!/bin/sh
# 16.3: a confirm must list every older depends_on link.
. "$(dirname "$0")/t16_lib.sh"
decided a "Root A"
card b "B"
ok link b a --type depends_on --why "B from A"
decide_it b
decided d "D"
card c "C"
ok link c b --type depends_on --why "C reason for B"
ok link c d --type depends_on --why "C reason for D"
decide_it c
ok reopen b --reason invalidated --why "B changes."
ok status b decided
ok stale
has "stale #c"
no rederive c --confirm b
has "#d"
has "C reason for D"
has "rederive c --confirm"
echo "$OUT" | grep -E "rederive c --confirm (b,d|d,b)" >/dev/null || fail "no full command"
ok rederive c --confirm b,d
ok stale
echo "$OUT" | grep -F "#c" >/dev/null && fail "c still listed"
exit 0
