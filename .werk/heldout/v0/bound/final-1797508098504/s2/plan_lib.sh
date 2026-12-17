# Helper of the plan group (53.x). Source after lib.sh.
. "$(dirname "$0")/lib.sh"
export PATH="$FAKE_BIN:$PATH"

# plan_ticket <n> <title> <blocked_by>
plan_ticket() {
  printf 'title: %s\ncites: shop\nblocked_by: %s\nstories: 1\ntouches: %s\n\n## What to build\n\nBuild %s.\n\n## Acceptance criteria\n\n- [ ] %s works.\n\n## Checks\n\n- `make test`\n' "$2" "$3" "shop-module" "$2" "$2"
}

# plan_fixture <name> <builder tokens...>: a project copy in $SCRATCH/<name> with the decided card #shop
# "Checkout retries a failed payment", an unplaced ticket folder (two tickets, the second blocked by the first),
# a target repository and a fake-agent script. Leaves cwd in the project. Sets PROJ.
plan_fixture() {
  name=$1; shift
  newproj "$name"; PROJ="$SCRATCH/$name"; cd "$PROJ" || fail "no project"
  ok add shop --title "Checkout retries a failed payment" --why "A payment that fails is tried again." --parent what --status open --who me
  ok accept shop --actor you
  ok kill shop --form revisit --actor you
  ok status shop decided --actor you
  has "decided"
  mkdir -p .werk/plan/shop/tickets
  plan_ticket 1 "One" "" > .werk/plan/shop/tickets/01-one.md
  plan_ticket 2 "Two" "" > .werk/plan/shop/tickets/02-two.md
  printf '## User stories\n\n1. As a person, I want it.\n' > .werk/plan/shop/spec.md
  T="$SCRATCH/target"; mkdir -p "$T"
  git -C "$T" init -q -b main
  printf "test:\n\t@%s\n" "${PLAN_MAKE_TEST:-true}" > "$T/Makefile"; echo target > "$T/README"
  git -C "$T" add -A; git -C "$T" -c user.name=t -c user.email=t@t commit -q -m start
  ok target "$T"
  SCRIPT="$SCRATCH/script.json"
  bun "$S2/plan_script.ts" "$SCRIPT" "$@" || fail "script"
}

# plan_serve: builds the client into $SCRATCH/dist (once) and starts the core of cwd on it. Sets URL.
plan_serve() {
  if [ ! -f "$SCRATCH/dist/index.html" ]; then
    PLAN_DIST="$SCRATCH/dist" "$ROOT/node_modules/.bin/vite" build --config "$S2/plan_vite.config.ts" >"$SCRATCH/vite.log" 2>&1 || { cat "$SCRATCH/vite.log"; fail "client build"; }
  fi
  stop_core
  mkdir -p "$SCRATCH/ports"
  WERK_FAKE_SCRIPT="$SCRIPT" WERK_TREE_PORT_FIRST="$WERK_PORT_FIRST" WERK_TREE_PORT_LAST="$WERK_PORT_LAST" WERK_TREE_PORT_SIZE=10 \
    WERK_TREE_PORTS_DIR="$SCRATCH/ports" WERK_MACHINE_LOAD=0 \
    bun "$S2/plan_core.ts" "$PWD" "$SCRATCH/dist" >"$SCRATCH/core.log" 2>&1 </dev/null &
  SPID=$!; PIDS="$PIDS $SPID"
  i=0
  until grep -q "werk serving" "$SCRATCH/core.log" 2>/dev/null; do
    i=$((i + 1)); [ $i -le 300 ] || { cat "$SCRATCH/core.log"; fail "core did not start"; }
    kill -0 "$SPID" 2>/dev/null || { cat "$SCRATCH/core.log"; fail "core exited"; }
    sleep 0.1
  done
  URL=$(sed -n 's/.*werk serving .* at \(http[^ ]*\).*/\1/p' "$SCRATCH/core.log" | head -1)
  export URL PROJ SCRIPT SCRATCH S2
}

# plan_drive <step>: runs the browser part.
plan_drive() {
  bun "$S2/plan.ts" "$1"; rc=$?
  [ $rc -eq 0 ] || fail "browser steps of $1 failed (exit $rc)"
  echo "PASS $1"
}

plan_cleanup() { pkill -9 -f "$SCRATCH" 2>/dev/null; cleanup; }
trap plan_cleanup EXIT
