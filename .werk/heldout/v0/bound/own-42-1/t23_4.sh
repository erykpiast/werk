#!/bin/sh
# 23.4: accepting a new body on a decided card with no kill criterion is refused.
# The only decided card that lacks a kill criterion is a root card (a decided card cannot lose one).
. "$(dirname "$0")/t23_lib.sh"
ok show what
has "status: decided"
lacks "kill criteria"
ok propose what --ops '[{"tag":"new","new":"Every requirement is written down."}]'
no accept what --actor you
has "kill"
has "no kill criterion is on record"
ok show what
echo "$OUT" | sed '/pending change/,$d' | grep -F "Every requirement is written down." >/dev/null && fail "body already changed"
echo ok
