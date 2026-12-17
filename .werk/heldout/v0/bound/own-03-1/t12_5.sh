#!/bin/sh
. "$(dirname "$0")/t12_lib.sh"
# The card titled "what" is a child of the root card, so it has a parent to show.
card wht "what"
for c in d1 d2 o1; do card $c "Child $c" wht; done
for c in wht d1 d2; do ok who $c me; ok kill $c --form manual --text t; done
ok status wht decided
ok status d1 decided
ok status d2 decided
ok add g1 --title "Ghost" --parent wht
ok show wht
has "rollup: 3 cards: 1 open, 0 proto, 2 decided; 0 unchallenged"
ok show what
has "wht"
echo "$OUT" | grep -F "#wht" | grep -F "3 cards: 1 open, 0 proto, 2 decided" >/dev/null || fail "no rollup on the child line for #wht"
