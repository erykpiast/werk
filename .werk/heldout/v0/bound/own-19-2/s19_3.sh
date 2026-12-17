#!/bin/sh
# 19.3: show of a removed card fails, says it was removed, names the restore command, and prints no body.
. "$(dirname "$0")/s19_lib.sh"
open_card session "Sessions last a day" "Session body words."
ok remove session --actor you
no show session
has "removed"; has "restore session"
lacks "Session body words."; lacks "Sessions last a day"
echo ok
