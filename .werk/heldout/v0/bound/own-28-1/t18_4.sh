#!/bin/sh
# 18.4: removals the product refuses.
# No verb or event makes a real card with no parent besides the top cards (an add needs a parent),
# so "lonely" is the top card "how": a real, parentless card that holds a child "kid".
. "$(dirname "$0")/t18_lib.sh"
card kid "Kid" how
ok add maybe --title "Maybe" --why "w" --body "Body." --parent what
no remove nonexistent --actor you
no remove how --reparent --actor you
echo "$OUT" | grep -iE "no parent|without a parent|has no parent" >/dev/null || fail "message does not say a card with no parent cannot be reparented"
echo "$OUT" | grep -iF "reparent" >/dev/null || fail "message does not name the reparent"
no remove maybe --actor you
has "discard"
ok show maybe
has "maybe"
echo ok
