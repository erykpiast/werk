#!/bin/sh
# 19.4: search with two terms lists the cards that hold both, of every status, most hits first.
. "$(dirname "$0")/s19_lib.sh"
# seat-price: decided, title and why hold the terms (3 hits)
ok add seat-price --title "Seat price" --why "invoice per seat" --parent what --actor you
ok accept seat-price --actor you
ok edit seat-price --who you --actor you
ok add seat-price:opt0 --kind option --title "A flat fee" --why_not "The flat fee loses" --actor you
ok link seat-price:opt0 seat-price --type alternative_to --actor you
ok accept seat-price:opt0 --actor you
ok kill seat-price --form manual --text "a test" --actor you
ok status seat-price decided --actor you
# invoice-pdf: open, body holds the terms (4 hits with its title)
open_card invoice-pdf "Invoice PDF" "The invoice shows each seat, and a seat column"
# tax: proto, a rejected option holds the terms in its why-not
ok add tax --title "Tax lines" --body "Tax words." --parent what --status proto --actor you
ok accept tax --actor you
ok add tax:opt0 --kind option --title "Tax on seats" --why_not "Seat tax breaks the invoice" --actor you
ok link tax:opt0 tax --type alternative_to --actor you
ok accept tax:opt0 --actor you
# login: decided, holds neither term
decide login "Login by link"
# a ghost and a removed card that hold both terms
ok add seat-ghost --title "Seat invoice draft" --parent what --actor you
open_card seat-old "Seat invoice old" "Old words."
ok remove seat-old --actor you
ok search "SEAT" "invoice"
for id in seat-price invoice-pdf tax; do has "#$id"; done
printf '%s\n' "$OUT" | grep -F "#seat-price" | grep -F "decided" | grep -F "Seat price" >/dev/null || fail "seat-price line lacks status or title"
printf '%s\n' "$OUT" | grep -F "#invoice-pdf" | grep -F "open" | grep -F "Invoice PDF" >/dev/null || fail "invoice-pdf line lacks status or title"
printf '%s\n' "$OUT" | grep -F "#tax" | grep -F "proto" | grep -F "Tax lines" >/dev/null || fail "tax line lacks status or title"
lacks "#login"; lacks "seat-ghost"; lacks "seat-old"
first=$(printf '%s\n' "$OUT" | grep -E '^#' | head -1)
printf '%s\n' "$first" | grep -F "#invoice-pdf" >/dev/null || fail "the card with the most hits is not first: $first"
n=$(printf '%s\n' "$OUT" | grep -cE '^#')
[ "$n" -eq 3 ] || fail "$n lines, want 3"
echo ok
