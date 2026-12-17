#!/bin/sh
# 19.2: show with no id prints the first top card, and leaves out the empty sections.
# The root card "what" holds no why, body or who in the base, and no command can set them: the test reads what the card has.
. "$(dirname "$0")/s19_lib.sh"
ok show
has "#what"; has "status: decided"
printf '%s\n' "$OUT" | grep -E '^(Options|Say|Ev)$' >/dev/null && fail "an empty section is printed"
lacks "Options"; lacks "Say"; lacks "Ev"
FIRST=$OUT
ok show what
[ "$FIRST" = "$OUT" ] || fail "show with no id differs from show what"
echo ok
