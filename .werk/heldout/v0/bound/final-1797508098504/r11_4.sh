#!/bin/sh
. "$(dirname "$0")/r11_lib.sh"
card login what
card session what
card session-ttl session
ok remove session --actor you
before=$(nlines)
no add session --title Session --parent what
has "werk restore session"
no link login session --type depends_on --why "login needs a session"
has "werk restore session"
no show session
has "removed"; has "werk restore session"
no restore session-ttl --actor you
has "session"
has "went out with #session"
ok show login; has "login"
[ "$(nlines)" -eq "$before" ] || fail "the log changed"
