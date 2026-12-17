#!/bin/sh
# 14.5: run the configured PostToolUse hook command on saved files in a scratch project.
. "$(dirname "$0")/lib.sh"
rc=0
cmd=$(bun -e 'const s=JSON.parse(await Bun.file(".claude/settings.json").text());console.log(s.hooks.PostToolUse[0].hooks[0].command)')
printf 'import { join } from "node:path";\nfunction f() {\n        return 1;\n}\nconsole.log(f());\n' > a.ts
out=$(printf '{"tool_input":{"file_path":"%s/a.ts"}}' "$WORK" | CLAUDE_PROJECT_DIR="$WORK" sh -c "$cmd" 2>&1); code=$?
[ $code -eq 0 ] || { echo "hook exit $code"; rc=1; }
[ -z "$out" ] || { echo "hook reported errors: $out"; rc=1; }
grep -q "node:path" a.ts && { echo "unused import stays"; rc=1; }
grep -q '^  return 1;' a.ts || { echo "indentation not fixed"; rc=1; }
printf 'debugger;\n' > b.ts
out=$(printf '{"tool_input":{"file_path":"%s/b.ts"}}' "$WORK" | CLAUDE_PROJECT_DIR="$WORK" sh -c "$cmd" 2>&1); code=$?
[ $code -eq 0 ] || { echo "hook blocked: exit $code"; rc=1; }
echo "$out" | grep -qi "debugger" || { echo "error not shown: $out"; rc=1; }
exit $rc
