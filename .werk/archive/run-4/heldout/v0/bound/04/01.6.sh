set -u
. "$(dirname "$0")/lib.sh"
fresh_clone
# Instruction file content
for pat in 'make dev' 'make lint' 'make typecheck' 'make test' 'make test-coverage' 'make e2e' 'server/' 'client/' 'decision map' 'build-rule'; do
  grep -q -- "$pat" AGENTS.md || { echo "AGENTS.md lacks: $pat"; exit 1; }
done
[ "$(tr -d '[:space:]' < CLAUDE.md)" = "@AGENTS.md" ] || { echo "CLAUDE.md is not only a pointer"; cat CLAUDE.md; exit 1; }
# Permissions
bun -e '
const s = JSON.parse(await Bun.file(".claude/settings.json").text());
const a = s.permissions?.allow ?? [], k = s.permissions?.ask ?? [];
const fail = (m) => { console.log(m); process.exit(1); };
if (!a.some(x => /^Bash\(make[: ]/.test(x))) fail("make not allowed");
if (!a.some(x => /^Bash\(werk[: ]/.test(x))) fail("werk not allowed");
for (const v of ["accept","remove","restore"]) if (!k.some(x => x.startsWith("Bash(werk "+v))) fail("no ask for werk "+v);
const h = (s.hooks?.PostToolUse ?? []).find(h => /Edit/.test(h.matcher) && /Write/.test(h.matcher));
if (!h) fail("no PostToolUse edit hook");
await Bun.write("hookcmd", h.hooks[0].command);
' || exit 1
make install >/dev/null 2>&1
cat > server/hooked.ts <<'EOS'
export function f(a: number) {
      return a +    1;
}
export function g(x: any) {
  return x;
}
EOS
cmd=$(cat hookcmd)
echo "{\"tool_name\":\"Edit\",\"tool_input\":{\"file_path\":\"$W/server/hooked.ts\"}}" | sh -c "$cmd" >hook.out 2>hook.err; rc=$?
grep -qE '^  return a \+ 1;' server/hooked.ts || { echo "file not formatted"; cat server/hooked.ts; exit 1; }
[ $rc -eq 2 ] || { echo "hook exit $rc, want 2 to show lint errors"; exit 1; }
grep -q "noExplicitAny" hook.err || { echo "lint error not shown to agent"; cat hook.err; exit 1; }
