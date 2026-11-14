#!/bin/sh
# 27.3: find lists breadth first; with no id it reads each top card's tree.
. "$(dirname "$0")/t27_lib.sh"
card billing "Billing" what
card invoices "Invoices" billing
card search "Search" what
card rules "Build rules" how
ok add billing:opt0 --kind option --title "An option" --why_not "no"
accept billing:opt0
ok find
ids=$(echo "$OUT" | grep '^#' | sed -E 's/^#([a-z0-9:-]+) .*/\1/' | grep -E '^(billing|search|invoices)$' | tr '\n' ' ')
[ "$ids" = "billing search invoices " ] || fail "order is: $ids"
has "Build rules"
absent "An option"; absent ":opt0"
echo ok
