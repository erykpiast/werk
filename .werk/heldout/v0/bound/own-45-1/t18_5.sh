#!/bin/sh
# 18.5: a removed card counts in no rollup; writes against it are refused; a restore counts it again.
. "$(dirname "$0")/t18_lib.sh"
card feature "Feature"
decide_it feature
decided k1 "Kid one" feature
decided k2 "Kid two" feature
decided k3 "Kid three" feature
ok show feature
has "rollup: 3 cards"
ok remove k2 --actor you
ok show feature
has "rollup: 2 cards"
no retitle k2 "New title"
has "restore"
no link k2 k1 --type depends_on --why "x"
has "restore"
ok restore k2
ok show feature
has "rollup: 3 cards"
echo ok
