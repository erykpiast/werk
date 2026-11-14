#!/bin/sh
# 23.7: the person discards a pending removal.
. "$(dirname "$0")/t23_lib.sh"
decided l "Card l"
ok remove l
ok show l
has "removal"
ok discard l --actor you
ok show l
lacks "pending"
ok removed
has "nothing is removed"
echo ok
