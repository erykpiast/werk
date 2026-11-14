#!/bin/sh
# 17.4: search with no term lists one line per decided card, no open or proto card.
. "$(dirname "$0")/t17_lib.sh"
decided d1 "Decided one"
decided d2 "Decided two"
card o1 "Open one"
ok add p1 --title "Proto one" --status proto --parent what
accept p1
ok search
echo "$OUT" | grep -F "#d1 Decided one" >/dev/null || fail "d1 missing"
echo "$OUT" | grep -F "#d2 Decided two" >/dev/null || fail "d2 missing"
lacks "o1"
lacks "p1"
lacks "Open one"
lacks "Proto one"
[ "$(echo "$OUT" | grep -c '^#')" -ge 2 ] || fail "too few lines"
echo "$OUT" | grep -E '^#' | grep -vE '^#[a-z0-9:_-]+ ' && fail "bad line"
echo ok
