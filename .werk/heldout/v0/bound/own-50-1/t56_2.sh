#!/bin/sh
. "$(dirname "$0")/t56_lib.sh"
real q; real d; real e
ok link d q --type depends_on --why "D takes Q."
ok link e d --type depends_on --why "E takes D."
decide q; decide d; decide e
no retitle q "New title"
has "werk propose"
ok propose q --why "The new why of Q."
ok accept q --actor you
ok show q
has "status: decided"
ok show d
has "STALE"
has "amended"
has "The new why of Q."
ok show e
hasnt "STALE"
echo PASS
