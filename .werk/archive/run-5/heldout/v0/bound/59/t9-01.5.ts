import { readFileSync } from "node:fs";
import { join } from "node:path";
import { done, ok, root } from "./t9-lib.ts";
import { put, repoCopy, sh } from "./t9-a-lib.ts";

// Rules of the shared settings. A session cannot be driven here, so the rules are read the way Claude Code reads them.
const settings = JSON.parse(readFileSync(join(root, ".claude/settings.json"), "utf8"));
const allow: string[] = settings.permissions?.allow ?? [];
const ask: string[] = settings.permissions?.ask ?? [];
ok(allow.includes("Bash(make)") && allow.includes("Bash(make:*)"), "make targets run with no question");
ok(allow.includes("Bash(werk:*)"), "werk commands run with no question");
for (const v of ["accept", "remove", "restore"]) ok(ask.includes(`Bash(werk ${v}:*)`), `werk ${v} asks the person first`);
// An ask rule outranks an allow rule from any settings file; the personal file is out of the repository.
ok(readFileSync(join(root, ".gitignore"), "utf8").split("\n").includes(".claude/settings.local.json"), "personal settings are not shared");

// The hook.
const hook = settings.hooks?.PostToolUse?.[0];
ok(hook?.matcher === "Write|Edit|MultiEdit", "hook runs after write and edit");
const cmd: string = hook?.hooks?.[0]?.command ?? "";
ok(cmd.length > 0, "hook has a command");
const d = repoCopy();
const bad = 'import { unused } from "node:path";\nexport function f( a:number ){\nreturn   a+1\n}\n';
put(d, "src/hooked.ts", bad);
put(d, "src/other.ts", bad);
const input = JSON.stringify({ tool_input: { file_path: join(d, "src/hooked.ts") } });
const r = Bun.spawnSync(["sh", "-c", cmd], { cwd: d, stdin: Buffer.from(input), stdout: "pipe", stderr: "pipe" });
ok(r.exitCode === 0, `hook does not block the edit: exit ${r.exitCode} ${r.stderr}`);
const after = readFileSync(join(d, "src/hooked.ts"), "utf8");
ok(!after.includes("unused"), `unused import removed: ${after}`);
ok(after.includes("\treturn a + 1;"), `file formatted: ${after}`);
ok(readFileSync(join(d, "src/other.ts"), "utf8") === bad, "the hook ran on that file only");

// An error the hook cannot fix is shown to the agent.
put(d, "src/hooked2.ts", "export const x: any = 1;\n");
const r2 = Bun.spawnSync(["sh", "-c", cmd], { cwd: d, stdin: Buffer.from(JSON.stringify({ tool_input: { file_path: join(d, "src/hooked2.ts") } })), stdout: "pipe", stderr: "pipe" });
const shown = r2.stdout.toString() + r2.stderr.toString();
ok(r2.exitCode === 2 && /noExplicitAny|any/.test(shown), `unfixable error is shown to the agent (exit 2 + message): exit ${r2.exitCode} ${shown}`);
done();
