# Helper for the v0/16 tests, on top of the v0/12 helper.
here=$(cd "$(dirname "$0")" && pwd)
. "$here/t12_lib.sh"
# decided <id> <title> [parent]: a card that is accepted and decided.
decided() {
  card "$1" "$2" "${3:-what}"
  ok who "$1" me
  ok add "$1:opt0" --kind option --title "Other way of $1" --why_not "Weighed and lost."
  ok link "$1:opt0" "$1" --type alternative_to
  accept "$1:opt0"
  ok kill "$1" --form manual --text "a test"
  ok status "$1" decided
}
# decide_it <id>: who, option, kill, decided for an accepted card.
decide_it() {
  ok who "$1" me
  ok add "$1:opt0" --kind option --title "Other way of $1" --why_not "no"
  ok link "$1:opt0" "$1" --type alternative_to
  accept "$1:opt0"
  ok kill "$1" --form manual --text "t"
  ok status "$1" decided
}
