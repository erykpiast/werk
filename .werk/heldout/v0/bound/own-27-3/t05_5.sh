#!/bin/sh
. "$(dirname "$0")/t05_lib.sh"
new_project p; serve_in "$SCRATCH/p"; cd "$SCRATCH/p"
ok add A --title "Card A" --why "Why A" --parent what --actor you
ok add B --title "Card B" --why "Why B" --parent what --actor you
kill "$SERVE_PID"; SERVE_PID=""; sleep 0.5
n=$(wc -l < .werk/log.jsonl | tr -d ' ')
bad='{"type":"map:node-added","id":"bad","kind":"card","title":"Bad","why":"w","body":"","status":"open","who":null,"parent":"nonexistent","whyNot":"","url":"","finding":"","noBasis":"","unchallenged":"","obligation":"","at":"2026-12-17T01:50:35.685Z","actor":"person"}'
{ head -n $((n - 1)) .werk/log.jsonl; echo "$bad"; tail -n 1 .werk/log.jsonl; } > "$SCRATCH/log2"
mv "$SCRATCH/log2" .werk/log.jsonl
badline=$n
for round in 1 2; do
  ok show A
  first=$(printf '%s\n' "$OUT" | sed -n 1p)
  echo "$first" | grep -Eq "^warning: .*line $badline[^0-9].*no card #nonexistent" || fail "round $round: first line is not the warning: $first"
  [ "$(printf '%s\n' "$OUT" | grep -c '^warning')" -eq 1 ] || fail "round $round: not one warning"
  echo "$OUT" | grep -q "#A — Card A" || fail "round $round: card A missing"
done
ok show B
echo "$OUT" | grep -q "#B — Card B" || fail "card B missing"
