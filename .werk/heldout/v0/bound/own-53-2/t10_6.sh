#!/bin/sh
. "$(dirname "$0")/t10_lib.sh"
new_project p; serve_in "$SCRATCH/p"; cd "$SCRATCH/p"
card x "We charge per seat"
ok show x
BEFORE=$OUT
LOG=$(find "$SCRATCH/p/.werk" -type f -name '*.jsonl' | head -1)
[ -n "$LOG" ] || fail "no log file found"
LINES=$(wc -l < "$LOG")
run status x done
[ "$RC" -ne 0 ] || fail "status done was accepted"
for v in decided open proto; do echo "$OUT" | grep -q "$v" || fail "refusal does not name '$v'"; done
ok show x
[ "$OUT" = "$BEFORE" ] || fail "x changed"
run status nope decided
[ "$RC" -ne 0 ] || fail "status of a missing card was accepted"
has "nope"
has "no card|not found|no such"
[ "$(wc -l < "$LOG")" -eq "$LINES" ] || fail "the log changed"
