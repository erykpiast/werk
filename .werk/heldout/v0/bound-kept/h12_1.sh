#!/bin/sh
. "$(dirname "$0")/h12_lib.sh"
ghost export-command "Export command"
ok say export-command "Say what the export writes."
ok inbox
has "Say what the export writes."
hdr=$(printf '%s\n' "$OUT" | grep -E '^[0-9]+ +#export-command ' | head -1)
[ -n "$hdr" ] || fail "no note header with a position and the card id #export-command"
echo "$hdr" | grep -Eq '^[0-9]+ +#export-command +(you|agent|person)' || fail "header lacks position, card id and actor: $hdr"
lacks "earlier"
