#!/bin/sh
. "$(dirname "$0")/t56_lib.sh"
real l
ok remove l
ok show l
has "pending: removal"
no propose nosuchcard --why "A new why."
echo "$OUT" | grep -iE "not found|no node|no such|does not exist" >/dev/null || fail "the card is not reported as missing"
grep -c '"map:proposed"' "$WORK/.werk/log.jsonl" | grep -qx 0 || fail "a proposal was logged"
no propose l --why "A new why."
has "already has a pending change"
ok show l
has "pending: removal"
echo PASS
