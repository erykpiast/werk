#!/bin/sh
. "$(dirname "$0")/mapcli_lib.sh"
newproj p; cd "$SCRATCH/p"
# proto: tax with a rejected option
ok add tax --title "Tax rule" --why "Tax follows the buyer." --parent what --status proto --who you --actor you
ok add tax-opt --kind option --title "Tax per head" --why_not "Seat tax breaks the invoice" --actor you
ok link tax-opt tax --type alternative_to --actor you
ok accept tax --actor you
# open: invoice-pdf
ok add invoice-pdf --title "PDF export" --why "People want a file." --body "The invoice shows each seat, and a seat column" --parent what --status open --who you --actor you
ok accept invoice-pdf --actor you
# decided: seat-price
ok add seat-price --title "Seat price" --why "We send one invoice per seat, and each invoice names the seat." --parent what --status open --who you --actor you
ok add seat-price-opt --kind option --title "Flat fee" --why_not "No link to use" --actor you
ok link seat-price-opt seat-price --type alternative_to --actor you
ok kill seat-price --form revisit --text "revisit at any time" --actor you
ok status seat-price decided --actor you
ok accept seat-price --actor you
# decided: login
ok add login --title "Users sign in" --why "A link by mail." --parent what --status open --who you --actor you
ok add login-opt --kind option --title "Passwords" --why_not "Users forget them" --actor you
ok link login-opt login --type alternative_to --actor you
ok kill login --form revisit --text "revisit at any time" --actor you
ok status login decided --actor you
ok accept login --actor you
# ghost and removed
ok add seat-ghost --title "Seat invoice draft" --why "A draft." --parent what --status open --who you
ok add seat-old --title "Seat invoice old" --why "Old." --parent what --status open --who you --actor you
ok accept seat-old --actor you
ok remove seat-old --actor you
ok search "SEAT" "invoice"
has "seat-price"; has "invoice-pdf"; has "tax"
has "decided"; has "open"; has "proto"; has "Seat price"; has "PDF export"; has "Tax rule"
hasnt "login"; hasnt "seat-ghost"; hasnt "seat-old"
N=$(printf '%s\n' "$OUT" | grep -c '^#\|^[a-z]'); echo "lines: $N"
[ "$(printf '%s\n' "$OUT" | grep -c 'seat-price\|invoice-pdf\|tax')" -eq 3 ] || fail "expected exactly 3 result lines"
printf '%s\n' "$OUT" | grep -n . | sed -n 1p | grep -qF "seat-price" || fail "seat-price is not first"
printf '%s\n' "$OUT" | grep -n . | sed -n 3p | grep -qF "tax" || fail "tax is not last"
echo PASS
