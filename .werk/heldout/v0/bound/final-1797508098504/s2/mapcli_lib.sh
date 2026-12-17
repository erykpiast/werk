# mapcli helpers: build real cards with verbs only (the person is --actor you).
. "$(dirname "$0")/lib.sh"
# dcard <id> <parent> [<dep> <reason>]: a real decided card with one option and a revisit kill criterion.
dcard() {
  ok add "$1" --title "Title of $1" --why "Why of $1" --parent "$2" --status open --who you --actor you
  ok add "$1-opt" --kind option --title "Option of $1" --why_not "Why not of $1" --actor you
  ok link "$1-opt" "$1" --type alternative_to --actor you
  if [ -n "$3" ]; then ok link "$1" "$3" --type depends_on --why "$4" --actor you; fi
  ok kill "$1" --form revisit --text "revisit at any time" --actor you
  ok status "$1" decided --actor you
  ok accept "$1" --actor you
}
# ocard <id> <parent>: a real open card.
ocard() {
  ok add "$1" --title "Title of $1" --why "Why of $1" --parent "$2" --status open --who you --actor you
  ok accept "$1" --actor you
}
# amend <id> <why>: propose a new why and accept it as the person.
amend() { ok propose "$1" --why "$2" --actor you; ok accept "$1" --actor you; }
# Soft checks: record a failure and go on; end the test with `finish`.
FAILS=""
shas() { printf '%s\n' "$OUT" | grep -qF -- "$1" || FAILS="$FAILS
  output lacks: $1"; }
shasnt() { printf '%s\n' "$OUT" | grep -qF -- "$1" && FAILS="$FAILS
  output holds: $1"; return 0; }
finish() { if [ -n "$FAILS" ]; then echo "FAIL (soft checks):$FAILS"; exit 1; fi; echo PASS; }
