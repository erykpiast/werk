# Helper for the v0/17 ticket-folder tests: a work copy of the base project, this checkout's own command line, a served map.
. "$(dirname "$0")/s_lib.sh"
export BUN_OPTIONS="--tsconfig-override=$ROOT/.werk-heldout/tsconfig.run.json"
fail() { echo "FAIL: $*"; exit 1; }
new_project p
P=$SCRATCH/p
cd "$P"
# w <args>: runs the command line; output in $OUT (both streams, Bun's own noise line removed), exit code in $RC.
w() { OUT=$(werk "$@" 2>&1); RC=$?; OUT=$(echo "$OUT" | grep -v 'directory mismatch'); echo "\$ werk $*"; echo "$OUT"; echo "exit $RC"; }
ok() { w "$@"; [ "$RC" -eq 0 ] || fail "exit $RC: werk $*"; }
# decided_card <id>: an accepted, decided card under the top card "what".
decided_card() {
  ok add "$1" --title "Card $1" --why "Why $1." --body "Body of $1." --parent what
  ok accept "$1" --actor you
  ok edit "$1" --who me
  ok add "$1:opt0" --kind option --title "Other way of $1" --why_not "Weighed and lost."
  ok link "$1:opt0" "$1" --type alternative_to
  ok accept "$1:opt0" --actor you
  ok kill "$1" --form manual --text "a test"
  ok status "$1" decided
}
TICKETS=$P/.werk/plan/checkout/tickets
SPEC=$P/.werk/plan/checkout/spec.md
# ticket <number> <title> <blocked_by> <stories> [no-criterion]: writes one ticket file of the checkout folder.
ticket() {
  mkdir -p "$TICKETS"
  crit="## Acceptance criteria

- [ ] One.
"
  [ "${5:-}" = no-criterion ] && crit=""
  printf 'title: %s\ncites: checkout\nblocked_by: %s\nstories: %s\ntouches: board\n\n## What to build\n\nText.\n\n%s\n## Checks\n\n- `make test`\n' "$2" "$3" "$4" "$crit" > "$TICKETS/$1-t.md"
}
spec() { mkdir -p "$(dirname "$SPEC")"; printf '## User stories\n\n1. One.\n2. Two.\n3. Three.\n' > "$SPEC"; }
