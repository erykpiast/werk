#!/bin/sh
. "$(dirname "$0")/lib.sh"
newproj p; cd "$SCRATCH/p"
ok add C --title "Card C" --why "why c" --parent what --status open --who you
ok add D --title "Card D" --why "why d" --parent what --status open --who you
ok add C-opt --kind option --title "C option" --why_not "not this"
ok link C-opt C --type alternative_to
ok add survey --kind source --title "Survey" --finding "Buyers like seats"
ok add churn --kind source --title "Churn" --finding "Churn is high"
ok link C survey --type supported_by
ok link D survey --type supported_by
ok link C churn --type supported_by
ok discard C --actor you
w show C-opt; [ "$RC" -ne 0 ] || fail "C-opt still in map"
w show C; [ "$RC" -ne 0 ] || fail "C still in map"
w show churn; [ "$RC" -ne 0 ] || fail "churn still in map"
ok show survey
has "proposed"
ok show D
has "survey"
ok accept D --actor you
ok show survey
hasnt "proposed"
ok show D
has "Ev"
has "survey"
has "Buyers like seats"
hasnt "proposed"
echo PASS
