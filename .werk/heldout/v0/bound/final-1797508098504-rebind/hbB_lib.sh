# Helper of the fork-B held-out tests: a work copy of the base project and the checkout's own command line.
. "$(dirname "$0")/hb_lib.sh"
cd "$WORK"
# The command line starts a core when none runs; stop it at exit, then remove the copy.
trap 'p=$(sed -E "s/.*\"pid\":([0-9]+).*/\1/" "$WORK/.werk/core.json" 2>/dev/null); [ -n "$p" ] && kill "$p" 2>/dev/null; rm -rf "$WORK" "$DIST"' EXIT
# has <text> <needle>: succeeds when the text holds the needle.
has() { printf '%s' "$1" | grep -qF -- "$2"; }
q() { werk "$@" 2>/dev/null; }
# chatline <conversation> <speaker> <kind> <text>: appends one line to the chat log of a conversation (the folder the core reads).
chatline() {
  mkdir -p "$WORK/.werk/chat"
  printf '{"speaker":"%s","at":"2026-01-01T00:00:00Z","session":"sess1234","kind":"%s","text":"%s"}\n' "$2" "$3" "$4" >> "$WORK/.werk/chat/$1.jsonl"
}
# fill <conversation> <count>: appends that many spoken filler lines.
fill() { i=0; while [ "$i" -lt "$2" ]; do chatline "$1" agent spoken "filler $i"; i=$((i+1)); done; }
# The accept of an amend starts a reviewer that runs `claude`: the repo's fake agent goes first on the program search list.
export PATH="$ROOT/testing/fake-agent/bin:$PATH"
# mk <id> <title> <why> <body>: a decided card under what, with who decides, no option weighed, and a kill criterion.
mk() {
  q add "$1" --title "$2" --why "$3" --body "$4" --parent what --who me --unchallenged none >/dev/null || fail "add $1"
  q kill "$1" --form revisit >/dev/null || fail "kill $1"
  q accept "$1" --actor you >/dev/null || fail "accept $1"
  q status "$1" decided >/dev/null || fail "decide $1"
}
