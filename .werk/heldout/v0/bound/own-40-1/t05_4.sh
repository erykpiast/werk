#!/bin/sh
. "$(dirname "$0")/t05_lib.sh"
new_project p; serve_in "$SCRATCH/p"; cd "$SCRATCH/p"
ok add C --title "Card C" --why "Why C" --parent what
ok add D --title "Card D" --why "Why D" --parent what
ok add C-opt --kind option --title "Option" --why_not "It costs too much"
ok link C-opt C --type alternative_to --why "an option for C"
ok add survey --kind source --title "Survey" --url http://example.test/survey --finding "Most buyers count seats"
ok add churn --kind source --title "Churn" --url http://example.test/churn --finding "Churn follows price"
ok link C survey --type supported_by --why "C cites the survey"
ok link D survey --type supported_by --why "D cites the survey"
ok link C churn --type supported_by --why "C cites churn"
ok discard C --actor you
for gone in C C-opt churn; do
  run show "$gone"
  [ "$RC" -eq 1 ] || fail "$gone is still in the map"
done
ok show survey
echo "$OUT" | grep -q "(proposed)" || fail "survey is not shown as proposed"
ok accept D --actor you
ok show D
echo "$OUT" | grep -q "(proposed)" && fail "D is not real"
ok show survey
echo "$OUT" | grep -q "(proposed)" && fail "survey is not real"
ok show D
echo "$OUT" | grep -q "survey" || fail "the card of D does not show survey"
echo "$OUT" | grep -q "Most buyers count seats" || fail "the card of D does not show the finding of survey"
