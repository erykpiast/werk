# Helper for the v0/17 tests, on top of the v0/16 helper.
here=$(cd "$(dirname "$0")" && pwd)
. "$here/t16_lib.sh"
# decided_why <id> <title> <why> [parent]: an accepted, decided card with a why.
decided_why() {
  ok add "$1" --title "$2" --why "$3" --body "Body of $1." --parent "${4:-what}"
  accept "$1"
  decide_it "$1"
}
# lacks <text>: the output must not hold the text.
lacks() { echo "$OUT" | grep -iF -- "$1" >/dev/null && fail "unexpected '$1'"; return 0; }
