#!/bin/sh
. "$(dirname "$0")/t11_lib.sh"
ok add X --title "Export is its own command" --parent what
ok say X "Say what the export writes." --actor you
ok discard X
gone X
ok inbox
has "Say what the export writes."
ok add X --title "Export writes every order as one file" --parent what
ok show X
has "Say what the export writes."
has "proposed again"
first=$(echo "$OUT" | grep -n "Say what the export" | cut -d: -f1)
mark=$(echo "$OUT" | grep -n "proposed again" | cut -d: -f1)
[ "$first" -lt "$mark" ] || fail "marker before first note"
ok inbox
echo "$OUT" | grep -F "Say what the export writes." | grep -F "about earlier words" >/dev/null || fail "old note not labelled"
ok say X "Good." --actor you
ok show X
good=$(echo "$OUT" | grep -n "Good\." | cut -d: -f1)
[ -n "$good" ] && [ "$mark" -lt "$good" ] || fail "Good. not after marker"
ok inbox
echo "$OUT" | grep -F "Good." | grep -F "earlier" >/dev/null && fail "Good. labelled"
exit 0
