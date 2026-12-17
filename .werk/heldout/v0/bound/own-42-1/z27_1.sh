#!/bin/sh
# 27.1: find lists the work an agent can do now in one subtree.
# A card carries a mark only while it is decided, so Export (paused) and Reports (stale) stay decided: a card that is open waits instead.
. "$(dirname "$0")/z27_lib.sh"
card product "Product"
decided login "Login"
decided archive "Archive"
decided search "Search"
decided basis "Basis"
decided reports "Reports"
decided export "Export"
card billing "Billing" product
ok status billing proto
ok link reports basis --type depends_on --why "reports takes from basis"
ok link export archive --type depends_on --why "export takes from archive"
ok reopen archive --reason postponed --why "later"
ok reopen search --reason rejected --why "search lost"
ok reopen basis --reason invalidated --why "reports must be read again"
for c in login archive search reports export; do ok move "$c" --parent product; done
ok show export
has "PAUSED"
ok show reports
has "STALE"
ok show archive
has "postponed"
ok show login
has "status: decided"
ok show search
has "status: open"
ok find product
first=$(echo "$OUT" | head -1)
echo "$first" | grep -F "#product " >/dev/null || fail "product is not first: $first"
hasre "^#billing +proto +Billing"; hasre "^#search +open +Search"
absent "Login"; absent "Export"; absent "Reports"; absent "Archive"
[ "$(echo "$OUT" | grep -c '^#')" -eq 3 ] || fail "not three lines"
echo ok
