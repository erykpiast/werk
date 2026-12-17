#!/bin/sh
. "$(dirname "$0")/chat_lib.sh"
chat_proj p
printf '{"roles":{"chat":{"replies":[[]]}}}' >"$SCRATCH/script.json"
use_script "$SCRATCH/script.json"
rm -f .werk/core.json
w serve --no-such-flag
[ "$RC" -ne 0 ] || fail "serve --no-such-flag exited 0"
printf '%s\n' "$OUT" | grep -qiE 'unknown (option|flag)|unrecognized (option|flag)' || fail "no unknown option error in: $OUT"
printf '%s\n' "$OUT" | grep -qF -- '--no-such-flag' || fail "the error does not name the flag"
printf '%s\n' "$OUT" | grep -q 'werk serving' && fail "a server announced itself"
sleep 1
[ ! -f .werk/core.json ] || fail "a core lock exists: $(cat .werk/core.json)"
[ ! -f "$SCRIPT.launches.jsonl" ] || fail "an agent started"
# also the near-miss with a value
w serve --port=1 --nope
[ "$RC" -ne 0 ] || fail "serve --nope exited 0"
[ ! -f .werk/core.json ] || fail "a core lock exists after the second call"
echo PASS
