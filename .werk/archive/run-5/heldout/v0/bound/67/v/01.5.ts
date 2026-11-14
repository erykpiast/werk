// Step 01.5: the shared Claude Code settings and the format-and-lint hook.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { done, ok, root, tmp } from "./lib.ts";
import { makeCopy, put } from "./lib-g1.ts";

const settings = JSON.parse(readFileSync(join(root, ".claude/settings.json"), "utf8"));
const allow: string[] = settings.permissions?.allow ?? [];
const ask: string[] = settings.permissions?.ask ?? [];
const deny: string[] = settings.permissions?.deny ?? [];
ok(allow.includes("Bash(make)") && allow.includes("Bash(make:*)"), "a make target runs with no question");
ok(allow.includes("Bash(werk:*)"), "a werk command runs with no question");
for (const v of ["accept", "remove", "restore"]) {
	ok(ask.includes(`Bash(werk ${v}:*)`), `werk ${v} asks the person first`);
}
ok(deny.length === 0, "no deny rule blocks make or werk");
// An ask rule beats an allow rule of the personal settings: the personal file is not shared and the shared file keeps the ask rules.
const ignore = readFileSync(join(root, ".gitignore"), "utf8").split("\n");
ok(ignore.includes(".claude/settings.local.json"), "the personal settings file stays out of the repository");

// The hook: the command from the settings, run in the project root with the tool input on stdin.
const entry = (settings.hooks?.PostToolUse ?? [])[0];
ok(/Write/.test(entry?.matcher ?? "") && /Edit/.test(entry?.matcher ?? ""), "the hook runs after a write or an edit");
const command: string = entry?.hooks?.[0]?.command ?? "";
const dir = makeCopy();
const hook = (file: string) =>
	Bun.spawnSync(["sh", "-c", command], {
		cwd: dir,
		stdin: Buffer.from(JSON.stringify({ tool_input: { file_path: file } })),
		stdout: "pipe",
		stderr: "pipe",
	});
put(dir, "src/zz-edited.ts", 'import { a } from "./nope";\nexport function f() {\n      return 1\n}\n');
put(dir, "src/zz-other.ts", "export const x   = 1\n");
let r = hook(join(dir, "src/zz-edited.ts"));
ok(r.exitCode === 0, `the hook does not block the edit: ${r.stderr}`);
const edited = readFileSync(join(dir, "src/zz-edited.ts"), "utf8");
ok(edited === "export function f() {\n\treturn 1;\n}\n", `the file is formatted and the unused import is gone: ${JSON.stringify(edited)}`);
ok(readFileSync(join(dir, "src/zz-other.ts"), "utf8") === "export const x   = 1\n", "the hook touches no other file");

put(dir, "src/zz-bad.ts", "export const g = (y: any) => y;\n");
r = hook(join(dir, "src/zz-bad.ts"));
const shown = r.stdout.toString() + r.stderr.toString();
ok(r.exitCode !== 0 && /noExplicitAny/.test(shown), `an error that the hook cannot fix is shown to the agent (exit ${r.exitCode}): ${shown}`);
void tmp;
void writeFileSync;
done();
