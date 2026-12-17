#!/bin/sh
# 27.5: a stale card counts as stale and not in the postponed ring.
. "$(dirname "$0")/z27_lib.sh"
card rt "Root card"
decided p "P"
decided x "X"
decided q "Q"
ok link q p --type depends_on --why "q takes from p"
ok link q x --type depends_on --why "q takes from x"
ok reopen p --reason postponed --why "later"
ok reopen x --reason invalidated --why "x is open again"
for c in p x q; do ok move "$c" --parent rt; done
ok show q
has "STALE"; has "PAUSED"
browser 27.5
ok show rt
hasre "^rollup: .*1 stale"
hasre "^rollup: .*1 postponed"
echo ok
