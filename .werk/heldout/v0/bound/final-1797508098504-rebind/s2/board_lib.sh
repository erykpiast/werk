. "$(dirname "$0")/lib.sh"
BG="bun $S2/board_gen.ts"
# seed_board <file-lines...>: appends board events. Run before the first werk command of a project (or after stop_core).
mapl() { echo "$PWD/.werk/log.jsonl"; }
bd() { echo "$PWD/.werk/board.jsonl"; }
# ticket <title> <cites> <blocked_by> <stories>
mkticket() { printf 'title: %s\ncites: %s\nblocked_by: %s\nstories: %s\ntouches: board\n\n## What to build\n\nText.\n\n## Acceptance criteria\n\n- [ ] One.\n\n## Checks\n\n- `make test`\n' "$1" "$2" "$3" "$4"; }
# has_line <pattern>: an output line matches the regex
hasre() { printf '%s\n' "$OUT" | grep -qE -- "$1" || fail "output lacks line matching: $1"; }
SPEC=$(printf '## User stories\n\n1. One.\n2. Two.\n3. Three.\n')
# subtree_project <subtree>: the decided card <subtree> in the map, and its ticket folder path in TD, spec path in SP (spec written).
subtree_project() {
  $BG decided "$1" what >> "$(mapl)"
  TD="$PWD/.werk/plan/$1/tickets"; SP="$PWD/.werk/plan/$1/spec.md"
  mkdir -p "$TD"; printf '%s\n' "$SPEC" > "$SP"
}
noac() { mkticket "$@" | sed '/^## Acceptance criteria/,/^## Checks/{/^## Checks/!d;}'; }
# in_col <column> <id> : the list in OUT shows the id under that column header
in_col() { echo "$OUT" | awk -v c="$1" -v id="$2" '$0 ~ "^"c" \\(" {b=1;next} /^[a-z ]+ \(/{b=0} b && index($0,id){f=1} END{exit !f}'; }
