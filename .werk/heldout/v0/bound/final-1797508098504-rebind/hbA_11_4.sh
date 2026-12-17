#!/bin/sh
. "$(dirname "$0")/hbA_lib.sh"
cd "$WORK"
card login what; card session what; card session-ttl session
run remove session --actor you
[ $RC -eq 0 ] || fail "remove session failed"
run add session --title "Again" --parent what --actor you
[ $RC -ne 0 ] || fail "add of a removed id succeeded"
echo "$OUT" | grep -q "werk restore session" || fail "the add refusal does not say to run werk restore session"
run link login session --type depends_on --why "Login needs a session" --actor you
[ $RC -ne 0 ] || fail "link to a removed card succeeded"
echo "$OUT" | grep -q "werk restore session" || fail "the link refusal does not say to run werk restore session"
run show session
[ $RC -ne 0 ] || fail "show of a removed card succeeded"
echo "$OUT" | grep -qi "removed" || fail "show does not name the removal"
echo "$OUT" | grep -q "werk restore session" || fail "show does not name the restore of session"
run restore session-ttl --actor you
[ $RC -ne 0 ] || fail "restore of the child succeeded"
echo "$OUT" | grep -q "#session" || fail "the refusal does not name session as the parent to restore first"
run show login
[ $RC -eq 0 ] || fail "login is not shown"
echo "$OUT" | grep -q "status: open" || fail "login changed"
echo "$OUT" | grep -q "session" && fail "login has a link to session now"
run removed
[ "$(echo "$OUT" | grep -c '^#')" -eq 1 ] || fail "removed does not list exactly the one removal"
echo PASS
