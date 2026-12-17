#!/bin/sh
# 18.1: a removal takes the subtree and holds the link; an add of the id is refused; a restore brings it all back.
. "$(dirname "$0")/t18_lib.sh"
decided session "Session"
decided login "Login"
ok link login session --type depends_on --why "login needs a session"
decided session-ttl "Session ttl" session
ok show login
has "depends_on #session"
ok remove session --actor you
ok removed
has "session"
has "session-ttl"
no show session
has "removed"
has "restore"
ok show login
lacks "depends_on #session"
no add session --title "Again" --why "w"
has "restore"
has "#session"
ok restore session
ok show session
ok show session-ttl
ok show login
has "depends_on #session"
ok removed
has "nothing is removed"
lacks "#session"
echo ok
