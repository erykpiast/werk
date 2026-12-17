#!/bin/sh
. "$(dirname "$0")/h12_lib.sh"
ghost export-command "Export command"
ok say export-command "Say what the export writes."
ok discard export-command --actor agent
ok add export-command --title "Export writes every order as one file" --parent what --actor agent
ok say export-command "Good, now name the file."
ok inbox
a=$(printf '%s\n' "$OUT" | grep -n "Say what the export writes." | head -1 | cut -d: -f1)
b=$(printf '%s\n' "$OUT" | grep -n "Good, now name the file." | head -1 | cut -d: -f1)
[ -n "$a" ] && [ -n "$b" ] || fail "a note is missing"
[ "$a" -lt "$b" ] || fail "the older note is not first"
ha=$(printf '%s\n' "$OUT" | sed -n "$((a - 1))p")
hb=$(printf '%s\n' "$OUT" | sed -n "$((b - 1))p")
echo "$ha" | grep -iq "earlier words" || fail "old note header lacks the earlier-words label: $ha"
echo "$hb" | grep -iq "earlier" && fail "new note header has a label: $hb"
exit 0
