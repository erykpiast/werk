#!/bin/sh
# 23.5: a link reason is staged in a proposal; a direct relink is refused.
. "$(dirname "$0")/t23_lib.sh"
card c "Card c"
card b "Card b"
ok link b c --type depends_on --why "A death counts against the cap"
ok propose b --why-c "A dead pass is free"
ok show b
has "[-A death counts against the cap-]"
has "{+A dead pass is free+}"
no link b c --type depends_on --why "A dead pass is free"
has "propos"
accept b
ok show b
has "A dead pass is free"
lacks "A death counts against the cap"
echo ok
