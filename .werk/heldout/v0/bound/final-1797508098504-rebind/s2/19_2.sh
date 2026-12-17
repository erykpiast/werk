#!/bin/sh
. "$(dirname "$0")/mapcli_lib.sh"
newproj p; cd "$SCRATCH/p"
ok propose what --why "The product exists to record decisions." --who you --actor you
ok accept what --actor you
ok show
has "#what"; has "status: decided"; has "who decides: you"; has "The product exists to record decisions."
hasnt "Options"; hasnt "Say"; hasnt "Ev"
echo PASS
