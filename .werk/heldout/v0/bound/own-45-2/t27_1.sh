#!/bin/sh
# 27.1: find lists open and proto cards of a subtree that carry no mark.
. "$(dirname "$0")/t27_lib.sh"
product_tree
ok show export
has "PAUSED"
ok show reports
has "STALE"
ok show archive
has "postponed"
ok show login
has "status: decided"
ok find product
has "#product open Product"; has "#billing proto Billing"; has "#search open Search"
absent "Login"; absent "Export"; absent "Reports"; absent "Archive"
first=$(echo "$OUT" | head -1)
echo "$first" | grep -F "#product " >/dev/null || fail "product is not first: $first"
[ "$(echo "$OUT" | grep -c '^#')" -eq 3 ] || fail "not three lines"
echo ok
