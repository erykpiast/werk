import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, finish, need } from "./hd-lib";
import { checkoutCopy, run } from "./hd-lib-A";

const dir = checkoutCopy(true);
const s = JSON.parse(readFileSync(join(dir, ".claude/settings.json"), "utf8"));
const allow: string[] = s.permissions?.allow ?? [];
const ask: string[] = s.permissions?.ask ?? [];
const deny: string[] = s.permissions?.deny ?? [];
check(allow.includes("Bash(make)") && allow.includes("Bash(make:*)"), "make targets are allowed");
check(allow.includes("Bash(werk:*)"), "werk commands are allowed");
for (const v of ["accept", "remove", "restore"]) {
	check(ask.includes(`Bash(werk ${v}:*)`), `werk ${v} has an ask rule`);
	check(!allow.includes(`Bash(werk ${v}:*)`) && !deny.includes(`Bash(werk ${v}:*)`), `werk ${v} is not in allow or deny of the shared settings`);
}
// An ask rule beats an allow rule in Claude Code (deny, then ask, then allow); an ask in the shared project file stays under a personal allow.
check(ask.length >= 3, "ask rules are in the shared (checked-in) settings, which a personal allow does not override");
const ign = readFileSync(join(dir, ".gitignore"), "utf8").split("\n");
check(ign.includes(".claude/settings.local.json"), "personal settings are ignored by git (kept apart from the shared file)");

const hook = s.hooks?.PostToolUse?.[0];
need(hook && /Edit/.test(hook.matcher) && /Write/.test(hook.matcher), "a PostToolUse hook for Write/Edit exists");
const cmd: string = hook.hooks[0].command;

const other = join(dir, "src/hd-other.ts");
const target = join(dir, "src/hd-target.ts");
const messy = 'import { join } from "node:path";\nexport function f() {\n        return   1;\n}\n';
writeFileSync(other, messy);
writeFileSync(target, messy);
const hookRun = (file: string) => {
	const r = Bun.spawnSync(["sh", "-c", cmd], { cwd: dir, stdin: Buffer.from(JSON.stringify({ tool_name: "Write", tool_input: { file_path: file } })), stdout: "pipe", stderr: "pipe", timeout: 60000 });
	return { code: r.exitCode, all: r.stdout.toString() + r.stderr.toString() };
};
const r = hookRun(target);
const after = readFileSync(target, "utf8");
console.log("hook:", r, JSON.stringify(after));
check(r.code === 0, `the hook does not block the edit (exit ${r.code})`);
check(after === "export function f() {\n\treturn 1;\n}\n", `the file is formatted and the unused import is gone: ${JSON.stringify(after)}`);
check(readFileSync(other, "utf8") === messy, "the hook ran on that file only (the other file is unchanged)");
// An error the hook cannot fix is shown to the agent.
writeFileSync(target, "const x = 1;\nx = 2;\nexport { x };\n");
const r2 = hookRun(target);
console.log("unfixable:", r2);
check(r2.code === 2 && /noConstAssign|constant|assign/i.test(r2.all), `an unfixable error is shown to the agent (exit ${r2.code}, output has the error)`);
finish();
