import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, finish, root } from "./lib.ts";
import { drop, run, scratch } from "./lib-A.ts";

// ---- permissions of the shared settings ----
const settings = JSON.parse(readFileSync(join(root, ".claude/settings.json"), "utf8"));
const perm = settings.permissions ?? {};
const allow: string[] = perm.allow ?? [];
const ask: string[] = perm.ask ?? [];
const deny: string[] = perm.deny ?? [];
// A small matcher for the rule shape Bash(prefix:*), Bash(exact).
const matches = (rule: string, cmd: string): boolean => {
	const m = /^Bash\((.*)\)$/.exec(rule);
	if (!m) return false;
	const body = m[1] as string;
	if (body.endsWith(":*")) {
		const p = body.slice(0, -2);
		return cmd === p || cmd.startsWith(`${p} `);
	}
	return cmd === body;
};
// Claude Code order: deny, then ask, then allow; the first list with a match decides, in any settings file.
const decide = (cmd: string, personalAllow: string[] = []): string => {
	if (deny.some((r) => matches(r, cmd))) return "deny";
	if (ask.some((r) => matches(r, cmd))) return "ask";
	if ([...allow, ...personalAllow].some((r) => matches(r, cmd))) return "allow";
	return "ask-default";
};
for (const cmd of ["make", "make test", "make check", "make lint", "werk show how", "werk add x", "werk init"])
	check(decide(cmd) === "allow", `"${cmd}" runs with no question (got ${decide(cmd)})`);
for (const cmd of ["werk accept card-1", "werk remove card-1", "werk restore card-1"]) {
	check(decide(cmd) === "ask", `"${cmd}" asks the person first (got ${decide(cmd)})`);
	check(decide(cmd, [cmd, "Bash(werk:*)", `Bash(${cmd.split(" ").slice(0, 2).join(" ")}:*)`]) === "ask", `a personal allow rule does not turn the question off for "${cmd}"`);
}
check(!deny.some((r) => /werk (accept|remove|restore)/.test(r)), "the three commands are asked, not denied");

// ---- the format-and-lint hook ----
const hook = settings.hooks?.PostToolUse?.[0];
check(/Write/.test(hook?.matcher) && /Edit/.test(hook?.matcher), `the hook runs after Write and Edit: ${hook?.matcher}`);
const command: string = hook?.hooks?.[0]?.command ?? "";
check(command.length > 0, "a hook command is configured");

const d = scratch();
const target = join(d, "src/hook-target.ts");
const other = join(d, "src/hook-other.ts");
const badOther = "export const other   =    1\n";
writeFileSync(other, badOther);
writeFileSync(target, 'import { join } from "node:path";\nexport function f(a: number) {\n        return a   +  1\n}\n');
const input = JSON.stringify({ tool_name: "Write", tool_input: { file_path: target } });
const r = run(["sh", "-c", command], d, {}, input);
const after = readFileSync(target, "utf8");
check(r.code === 0, `the hook does not block the edit (exit ${r.code}): ${r.out}`);
check(!/node:path/.test(after), `the unused import is gone:\n${after}`);
check(!/ {8}return|a {3}\+/.test(after) && /\treturn a \+ 1;/.test(after), `the file is formatted:\n${after}`);
check(readFileSync(other, "utf8") === badOther, "the hook ran on that file only (the other file is untouched)");

// An error the hook cannot fix is shown to the agent.
writeFileSync(target, "export const g = (v: any) => v;\n");
const bad = run(["sh", "-c", command], d, {}, JSON.stringify({ tool_name: "Edit", tool_input: { file_path: target } }));
check(bad.code !== 0 && /noExplicitAny|any/.test(bad.out), `an error the hook cannot fix is shown (exit ${bad.code}): ${bad.out}`);
drop(d);
finish();
