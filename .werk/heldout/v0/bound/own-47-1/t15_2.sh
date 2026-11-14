#!/bin/sh
# 15.2: a ghost's words are frozen; who still works.
. "$(dirname "$0")/t12_lib.sh"
ok add q-ghost --title "A ghost" --body "Old body" --parent what
no edit q-ghost --body "A new body"
has "discard"
has "propose"
ok show q-ghost
echo "$OUT" | grep -F "A new body" >/dev/null && fail "body changed"
has "Old body"
ok edit q-ghost --who you
ok show q-ghost
echo "$OUT" | grep -iE "who.*you|you.*decide" >/dev/null || fail "show lacks decider you"
