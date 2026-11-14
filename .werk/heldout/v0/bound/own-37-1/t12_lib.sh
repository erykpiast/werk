# Helper for the v0/12 tests, on top of the v0/06 helper.
here=$(cd "$(dirname "$0")" && pwd)
. "$here/t06_lib.sh"
# card <id> <title> [parent]: add a card and accept it as the person.
card() { ok add "$1" --title "$2" --body "Body of $1." --parent "${3:-what}"; accept "$1"; }
# order <a> <b> ...: the words must appear in the output in this order, on separate numbered lines.
