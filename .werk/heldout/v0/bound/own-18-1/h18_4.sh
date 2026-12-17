#!/bin/sh
# 18.4: marked cards are listed in fix order, two lines each.
. "$(dirname "$0")/h18_lib.sh"
decided A "Card A"
decided B "Card B"
decided C "Card C"
ok link B A --type depends_on --why "B reads A"
ok link C A --type depends_on --why "C reads A"
ok link C B --type depends_on --why "C reads B"
ok reopen A --reason rejected --why "Per-seat pricing is out."
ok stale
has "stale #B"
has "stale #C"
nb=$(printf '%s\n' "$OUT" | grep -n '^stale #B' | cut -d: -f1)
nc=$(printf '%s\n' "$OUT" | grep -n '^stale #C' | cut -d: -f1)
[ "$nb" -lt "$nc" ] || fail "B is not before C ($nb, $nc)"
[ $(printf '%s\n' "$OUT" | grep -c .) -eq 4 ] || fail "not two lines per card"
for c in B C; do
  L=$(line_after "stale #$c")
  for w in "#A" "rejected" "$TODAY"; do
    printf '%s' "$L" | grep -Fq -- "$w" || soft "second line of $c lacks: $w ($L)"
  done
done
finish
