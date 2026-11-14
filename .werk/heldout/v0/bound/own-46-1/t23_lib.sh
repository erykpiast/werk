# Helper for the v0/23 tests, on top of the v0/17 helper.
here=$(cd "$(dirname "$0")" && pwd)
. "$here/t17_lib.sh"
SEAT1="We charge per seat."
SEAT2="Seats are counted monthly."
# seatq <id>: a decided card with a two-block body, who you, one option and a kill criterion.
seatq() {
  ok add "$1" --title "Seat pricing $1" --why "Seats drive the price." --body "$SEAT1

$SEAT2" --parent what --who you
  accept "$1"
  ok add "$1:opt0" --kind option --title "Other way of $1" --why_not "no"
  ok link "$1:opt0" "$1" --type alternative_to
  accept "$1:opt0"
  ok kill "$1" --form manual --text "t"
  ok status "$1" decided
}
