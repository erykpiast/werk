// 01.5: shared Claude Code settings and the format-and-lint hook.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { check, copyCheckout, finish, put, root, run } from "./bb-A-lib.ts";

const settings = JSON.parse(readFileSync(join(root, ".claude/settings.json"), "utf8"));
const allow: string[] = settings.permissions?.allow ?? [];
const ask: string[] = settings.permissions?.ask ?? [];
// A permission rule `Bash(make:*)` covers `make <anything>`; `Bash(werk:*)` covers every werk command.
check(allow.includes("Bash(make)") && allow.includes("Bash(make:*)"), "settings do not allow make targets without a question");
check(allow.includes("Bash(werk:*)"), "settings do not allow werk commands without a question");
for (const verb of ["accept", "remove", "restore"])
	check(ask.includes(`Bash(werk ${verb}:*)`), `settings do not ask before werk ${verb}`);
// The personal settings are another file; an ask rule of the shared file is not turned off by an allow rule there (Claude Code checks ask rules before allow rules). The shared file has no deny/allow rule that names these verbs.
check(!allow.some((r) => /werk (accept|remove|restore)/.test(r)), "the shared allow list names accept/remove/restore");
check(readFileSync(join(root, ".gitignore"), "utf8").split("\n").includes(".claude/settings.local.json"), "personal settings are not ignored by git");

// The hook, in a copy.
const hook = settings.hooks?.PostToolUse?.[0];
check(/Write/.test(hook?.matcher ?? "") && /Edit/.test(hook?.matcher ?? ""), "the hook has no Write/Edit matcher");
const command: string = hook?.hooks?.[0]?.command ?? "";
check(command !== "", "no hook command");
const d = copyCheckout();
const runHook = (file: string) =>
	Bun.spawnSync(["sh", "-c", command], {
		cwd: d,
		stdin: new TextEncoder().encode(JSON.stringify({ tool_name: "Edit", tool_input: { file_path: join(d, file) } })),
		stdout: "pipe",
		stderr: "pipe",
		env: { ...process.env, WERK_USER_DIR: join(d, ".home") } as Record<string, string>,
	});

const messyOther = "export const other   = 1\n";
put(d, "src/bbother.ts", messyOther);
put(d, "src/bbhook.ts", 'import { a } from "./nope";\nexport function f() {\n      return 1\n}\n');
let r = runHook("src/bbhook.ts");
check(r.exitCode === 0, `hook blocked the edit (exit ${r.exitCode}): ${r.stderr.toString()}`);
check(readFileSync(join(d, "src/bbhook.ts"), "utf8") === "export function f() {\n\treturn 1;\n}\n", `file not formatted/unused import not removed: ${JSON.stringify(readFileSync(join(d, "src/bbhook.ts"), "utf8"))}`);
check(readFileSync(join(d, "src/bbother.ts"), "utf8") === messyOther, "the hook changed another file");

put(d, "src/bbbad.ts", "export const x = (y: any) => y;\n");
r = runHook("src/bbbad.ts");
const msg = r.stderr.toString();
check(r.exitCode === 2, `an unfixable error did not exit with 2 (got ${r.exitCode})`);
check(/noExplicitAny|any/.test(msg), `the unfixable error is not shown on stderr: ${msg.slice(0, 300)}`);
void existsSync; void writeFileSync; void run;
finish();
