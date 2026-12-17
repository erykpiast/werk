#!/bin/sh
# Runs the Stop hook (make -s hook -> bun tools/hook.ts) in a scratch copy of the tracked files.
. "$(dirname "$0")/repo_lib.sh"
unset BUN_OPTIONS
C="$SCRATCH/copy"; mkdir -p "$C"
git -C "$ROOT" ls-files | (cd "$ROOT" && tar -cf - -T -) | tar -xf - -C "$C"
ln -s "$ROOT/node_modules" "$C/node_modules"
cd "$C" || exit 1
git init -q . && git config user.email t@t && git config user.name t
# log which steps run: each script appends its name to $LOG first
LOG="$SCRATCH/steps.log"; : > "$LOG"
LOG="$LOG" bun -e '
const fs=require("fs");const p=JSON.parse(fs.readFileSync("package.json","utf8"));
for(const k of ["fix","lint","typecheck"]) p.scripts[k]="echo "+k+" >> \""+process.env.LOG+"\"; "+p.scripts[k];
fs.writeFileSync("package.json",JSON.stringify(p,null,2)+"\n")' 2>&1 | grep -v "directory mismatch"
grep -q 'echo fix' package.json || fail "could not wrap scripts"
# The checkout's dependency links are stale (other worktree, missing react and happy-dom), so the
# project-wide type check cannot pass here. Scope the scratch copy's tsconfig to two files; the hook code is unchanged.
bun -e 'const fs=require("fs");const t=JSON.parse(fs.readFileSync("tsconfig.json","utf8"));t.include=["tools/hook-lib.ts","tools/zz_*.ts"];fs.writeFileSync("tsconfig.json",JSON.stringify(t,null,2)+"\n")' 2>&1 | grep -v "directory mismatch"
printf 'node_modules/\n' >> .gitignore
git add -A && git commit -qm base
grep -q "\"command\": \"make -s hook\"" .claude/settings.json || fail "Stop hook is not make -s hook"
grep -qE "^hook: deps" Makefile && grep -q "bun run hook" Makefile || fail "make hook does not run the hook script"
export CLAUDE_PROJECT_DIR="$C"
hook() { printf '{"hook_event_name":"Stop","stop_hook_active":%s}' "${1:-false}" | bun tools/hook.ts 2>"$SCRATCH/hook.err"; }
# baseline turn: no change
: > "$LOG"; out=$(hook); echo "baseline output: [$out] steps: [$(cat "$LOG" | tr '\n' ' ')]"
[ -z "$out" ] || fail "baseline hook output is not empty: $out"
[ ! -s "$LOG" ] || fail "baseline ran steps: $(cat "$LOG")"
# turn 1: edit twice, leave badly formatted with one type error
F=tools/zz_probe.ts
printf 'export const a   =  1;\n' > $F
printf 'export const   probe = (x:number)   =>   {\n  const y:string = x;\n   return y\n};\n' > $F
: > "$LOG"; out=$(hook); echo "turn1 output: $out"; echo "turn1 steps: [$(cat "$LOG" | tr '\n' ' ')]"
echo "--- file after turn1:"; cat $F
echo "$out" | grep -q '"decision":"block"' || fail "turn 1: hook did not block with the type error"
echo "$out" | grep -q 'zz_probe' || fail "turn 1: the reason does not name the file"
echo "$out" | grep -qiE 'TS2322|not assignable' || fail "turn 1: the reason shows no type error"
nerr=$(echo "$out" | grep -oE 'zz_probe\.ts\([0-9]+,[0-9]+\): error TS[0-9]+' | sort -u | wc -l)
[ "$nerr" -eq 1 ] || fail "turn 1: expected exactly 1 type error, saw $nerr"
grep -qF 'export const probe = (x: number) => {' $F || fail "turn 1: file was not formatted"
grep -qF 'return y;' $F && fail "turn 1: semicolon style not applied by format (asNeeded expected)"
grep -q '^fix$' "$LOG" || fail "turn 1: fix step did not run"
# turn 2: error fixed
printf 'export const probe = (x: number) => {\n  const y: string = String(x)\n  return y\n}\n' > $F
: > "$LOG"; out=$(hook); echo "turn2 output: [$out] steps: [$(cat "$LOG" | tr '\n' ' ')]"
[ -z "$out" ] || fail "turn 2: hook reported: $out"
# turn 3: no source file changed (a markdown file changes only)
echo "note" > zz_note.md
: > "$LOG"; out=$(hook); echo "turn3 output: [$out] steps: [$(cat "$LOG" | tr '\n' ' ')]"
[ -z "$out" ] || fail "turn 3: hook output: $out"
[ ! -s "$LOG" ] || fail "turn 3: steps ran: $(cat "$LOG")"
echo PASS
