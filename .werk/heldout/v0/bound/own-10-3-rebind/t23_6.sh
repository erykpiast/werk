#!/bin/sh
# 23.6: an agent's removal waits; accept takes it out; restore brings it back.
. "$(dirname "$0")/t23_lib.sh"
decided l "Card l"
ok remove l
ok show l
has "pending"
has "removal"
no propose l --why "again"
ok removed
has "nothing is removed"
ok accept l --actor you
no show l
ok removed
has "#l"
ok restore l
ok show l
lacks "pending"
ok removed
has "nothing is removed"
echo ok
