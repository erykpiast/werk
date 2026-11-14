#!/bin/sh
# 18.3: a restore brings back the old link with its mark; a restore under a removed parent names the parent.
. "$(dirname "$0")/t18_lib.sh"
decided auth "Auth"
decided api "API"
ok link api auth --type depends_on --why "api needs auth"
decided auth-token "Auth token" auth
ok reopen auth --reason invalidated --why "auth changed"
ok status auth decided
ok show api
has "STALE from #auth"
has "depends_on #auth"
BEFORE="$OUT"
ok remove auth --actor you
no restore auth-token
has "restore #auth"
ok show api
lacks "depends_on #auth"
ok restore auth
ok show api
has "depends_on #auth"
[ "$OUT" = "$BEFORE" ] || fail "show api differs after the restore"
echo ok
