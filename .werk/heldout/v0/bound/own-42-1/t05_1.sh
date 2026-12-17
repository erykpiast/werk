#!/bin/sh
. "$(dirname "$0")/t05_lib.sh"
new_project p; serve_in "$SCRATCH/p"; cd "$SCRATCH/p"
ok add pricing --title "Pricing" --why "Prices are set" --parent what --actor you
ok accept pricing --actor you
expect 0 "proposed.*#?seat-count" add seat-count --title "Seats are counted each month" --why "The invoice needs a seat count" --parent pricing
ok show seat-count
echo "$OUT" | grep -q "parent: #pricing" || fail "seat-count is not under pricing"
echo "$OUT" | grep -q "(proposed)" || fail "seat-count is not shown as proposed"
expect 1 "already" add "#seat-count" --title "Another title" --why "Another reason"
ok show seat-count
echo "$OUT" | grep -q "Seats are counted each month" || fail "first title is gone"
echo "$OUT" | grep -q "Another title" && fail "second title shows"
expect 0 "proposed" add loose-card --title "A card with no parent" --why "It has no place yet"
ok show loose-card
echo "$OUT" | grep -q "parent: #what" || fail "loose-card is not under what"
echo "$OUT" | grep -q "(proposed)" || fail "loose-card is not proposed"
