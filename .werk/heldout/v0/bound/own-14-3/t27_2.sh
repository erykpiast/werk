#!/bin/sh
# 27.2: find with --status proto lists only proto cards.
. "$(dirname "$0")/t27_lib.sh"
card product "Product"
card billing "Billing" product
ok status billing proto
card search "Search" product
decided login "Login"
ok move login --parent product
ok find product --status proto
has "#billing proto Billing"
absent "Product"; absent "Search"; absent "Login"
[ "$(echo "$OUT" | grep -c '^#')" -eq 1 ] || fail "not one line"
echo ok
