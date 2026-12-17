#!/bin/sh
# 18.2: a removal with reparent lifts the children to the parent; a restore puts them back.
. "$(dirname "$0")/t18_lib.sh"
card p "Parent card"
card x "Middle card" p
card c1 "Child one" x
card c2 "Child two" x
ok remove x --reparent --actor you
ok show p
has "refines #c1"
has "refines #c2"
ok removed
has "#x"
lacks "#c1"
lacks "#c2"
no show x
has "restore"
ok restore x
ok show x
has "refines #c1"
has "refines #c2"
ok show p
has "refines #x"
lacks "#c1"
lacks "#c2"
echo ok
