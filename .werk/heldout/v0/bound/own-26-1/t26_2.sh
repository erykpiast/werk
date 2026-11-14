#!/bin/sh
# 26.2: a decided build rule is listed, an open one is not; after it is decided a new agent lists both.
. "$(dirname "$0")/t26_lib.sh"
nocopy
rule rule-db "Tests run against a real database" yes
rule rule-log "Use one log per service" no
script "[[$INIT,$DONE]]"
serve
say_chat "hello" t1
wait_launches 1
p=$(prompt 1)
echo "$p" | grep -qF "Tests run against a real database" || fail "decided rule not listed"
echo "$p" | grep -qF "Use one log per service" && fail "open rule listed"
werk kill rule-log --form revisit >/dev/null || fail "kill"
werk status rule-log decided >/dev/null || fail "decide"
stop_serve
serve
say_chat "again" t2
wait_launches 2
p=$(prompt 2)
echo "$p" | grep -qF "Tests run against a real database" || fail "new agent: first title missing"
echo "$p" | grep -qF "Use one log per service" || fail "new agent: second title missing"
exit 0
