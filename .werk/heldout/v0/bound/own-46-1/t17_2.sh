#!/bin/sh
# 17.2: a ghost prints no rollup; its proposed option and source are marked proposed.
. "$(dirname "$0")/t17_lib.sh"
ok add g --title "A new rule" --why "Because." --parent what
ok add g:opt0 --kind option --title "The other rule" --why_not "It loses on cost."
ok link g:opt0 g --type alternative_to
ok add g:src0 --kind source --title "Pricing study" --finding "Buyers count seats."
ok link g g:src0 --type supported_by
ok show g
lacks "rollup"
echo "$OUT" | grep -E '^Options' >/dev/null || fail "no Options section"
echo "$OUT" | grep -E '^Ev' >/dev/null || fail "no Ev section"
echo "$OUT" | grep -F "g:opt0 (proposed)  The other rule" >/dev/null || fail "option row not marked proposed"
has "why not: It loses on cost."
echo "$OUT" | grep -F "g:src0 (proposed)  Pricing study" >/dev/null || fail "source row not marked proposed"
has "finding: Buyers count seats."
echo ok
