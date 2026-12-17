# Helper for the v0/22 tests, on top of the v0/17 helper.
here=$(cd "$(dirname "$0")" && pwd)
. "$here/t17_lib.sh"
# dep <id> <target>: an accepted, decided card with a depends_on link (with a reason) to the target.
dep() {
  card "$1" "Card $1"
  ok link "$1" "$2" --type depends_on --why "$1 takes from $2"
  decide_it "$1"
}
# section <id> <text>: the output of `werk show <id>` is kept; the text must appear.
after() { echo "$OUT" | sed -n "/$1/,\$p"; }
