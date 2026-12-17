#!/bin/sh
# 27.4: find does not list a ghost card or an option.
. "$(dirname "$0")/t27_lib.sh"
card product "Product"
ok add invoices --title "Invoice lists each seat" --body "Body." --parent product
ok add product:opt0 --kind option --title "An option of product" --why_not "no"
accept product:opt0
ok find product
has "#product open Product"
absent "Invoice lists each seat"; absent "An option of product"
[ "$(echo "$OUT" | grep -c '^#')" -eq 1 ] || fail "not one line"
echo ok
