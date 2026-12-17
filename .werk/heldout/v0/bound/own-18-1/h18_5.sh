#!/bin/sh
# 18.5: commands refuse input the product does not have.
. "$(dirname "$0")/h18_lib.sh"
decided A "Card A"
open_card X "Card X"
no reopen A --reason cancelled
has "cancelled"
for w in postponed invalidated rejected; do has "$w"; done
ok show A
has "status: decided"
no reopen X
has "open"
has "reopen"
no stale NOPE
has "NOPE"
has "no card"
no stale --kind sleeping
has "stale"
has "paused"
has "waiting"
finish
