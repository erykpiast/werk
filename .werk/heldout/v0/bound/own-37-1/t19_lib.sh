# Helper for the v0/19 tests, on top of the v0/12 helper.
here=$(cd "$(dirname "$0")" && pwd)
. "$here/t12_lib.sh"
CHATLOG="$WORK/.werk/chat/chat.jsonl"
mkdir -p "$WORK/.werk/chat"
: > "$CHATLOG"
# say <speaker> <kind> <text>: append one line to the chat log of the conversation "chat".
say() { printf '{"speaker":"%s","kind":"%s","at":"2026-01-01T00:00:00.000Z","session":"s1","text":"%s"}\n' "$1" "$2" "$3" >> "$CHATLOG"; }
# pad_to <n>: add filler spoken lines until the next line has position n.
pad_to() { while [ "$(wc -l < "$CHATLOG" | tr -d ' ')" -lt "$1" ]; do say person spoken "filler"; done; }
lacks() { echo "$OUT" | grep -iF -- "$1" >/dev/null && fail "unexpected '$1'"; return 0; }
