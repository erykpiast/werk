# Helper for the v0/19 steps 19.x: a work copy of the base project and this checkout's own command line.
here=$(cd "$(dirname "$0")" && pwd)
. "$here/h12_lib.sh"
CHATLOG="$WORK/.werk/chat/chat.jsonl"
mkdir -p "$WORK/.werk/chat"
: > "$CHATLOG"
# say_as <speaker> <text>: one spoken line in the conversation "chat".
say_as() { printf '{"speaker":"%s","kind":"spoken","at":"2026-01-01T00:00:00.000Z","session":"s1","text":"%s"}\n' "$1" "$2" >> "$CHATLOG"; }
# decide <id> <title>: a real card under "what", decided with who, an option and a kill criterion.
decide() {
  ok add "$1" --title "$2" --body "Body of $1." --why "Why of $1." --parent what --actor you
  ok accept "$1" --actor you
  ok edit "$1" --who you --actor you
  ok add "$1:opt0" --kind option --title "Flat fee for $1" --why_not "Flat fee loses for $1" --actor you
  ok link "$1:opt0" "$1" --type alternative_to --actor you
  ok accept "$1:opt0" --actor you
  ok kill "$1" --form manual --text "a test" --actor you
  ok status "$1" decided --actor you
}
# open_card <id> <title> <body>: a real open card under "what".
open_card() { ok add "$1" --title "$2" --body "$3" --parent what --actor you; ok accept "$1" --actor you; }
