#!/bin/sh
. "$(dirname "$0")/t06_lib.sh"
ok add b --title B --parent what
accept b
ok add a --title A --parent what
ok link a b --type depends_on --why "a needs what b gives"
ok show a
has "depends_on #b (held)"
has "a needs what b gives"
ok unlink a b --type depends_on
ok show a
echo "$OUT" | grep -F "depends_on #b" >/dev/null && fail "link still listed after unlink"
grep -F '"linked"' "$LOG" >/dev/null || fail "log lost the link event"
grep -F '"unlinked"' "$LOG" >/dev/null || fail "log lost the unlink event"
