#!/bin/sh
. "$(dirname "$0")/t05_lib.sh"
new_project p; serve_in "$SCRATCH/p"; cd "$SCRATCH/p"
for c in "X what" "Y X" "Z X"; do
  set -- $c
  ok add "$1" --title "Card $1" --why "Why $1" --parent "$2" --actor you
  ok accept "$1" --actor you
done
ok add G --title "Ghost G" --why "Why G" --parent X
ok add C --title "Ghost C" --why "Why C" --parent G
ok link C Z --type depends_on --why "C takes the seat count that Z defines"
log=$(cksum < .werk/log.jsonl)
expect 1 "real.*ghost|ghost" move Y --parent G
expect 1 "loop" link G C --type refines
expect 1 "ancestor" link C X --type depends_on --why "C needs X"
[ "$log" = "$(cksum < .werk/log.jsonl)" ] || fail "a refused write appended to the log"
ok show Y
echo "$OUT" | grep -q "parent: #X" || fail "Y left X"
ok show X
echo "$OUT" | grep -q -- "--depends_on-->" && fail "X shows a new link"
expect 1 "only the person" accept C
expect 0 "." accept "#C" --actor you
ok show G
echo "$OUT" | grep -q "parent: #X" || fail "G is not under X"
echo "$OUT" | grep -q "(proposed)" && fail "G is still proposed"
ok show C
echo "$OUT" | grep -q "parent: #G" || fail "C is not under G"
echo "$OUT" | grep -q "(proposed)" && fail "C is still proposed"
echo "$OUT" | grep -q "#C --depends_on--> #Z" || fail "no depends_on link"
echo "$OUT" | grep -q "(held)" && fail "the link is still held"
echo "$OUT" | grep -q "C takes the seat count that Z defines" || fail "reason missing"
