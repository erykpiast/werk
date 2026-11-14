import { readFileSync } from "node:fs";
import { join } from "node:path";
import { build, check, events, finish, need, records, script, ticketProject, withTarget } from "./hh-lib35.ts";
const p = ticketProject();
withTarget(p);
const finding = { run: { command: "werk say app/01 'security finding'" } };
const areas = ["design", "maintainability", "tests", "security", "performance"];
const sc = script(p, { builder: [[]], grader: [[]], ...Object.fromEntries(areas.map((a) => [`reviewer-${a}`, [a === "security" ? [finding] : []]])) });
build(p, { WERK_FAKE_SCRIPT: sc });
const launches = records(sc).filter((r) => r.role.startsWith("reviewer-") && r.kind === "launch");
need(launches.length > 0, `the build starts reviewers: ${JSON.stringify(records(sc).map((r) => [r.role, r.kind]))}`);
for (const l of launches) {
	const args = (l.args as string[]).join(" ");
	check(/sonnet/.test(args) && args.includes("git diff") && !/Edit|Write/.test(args), `${l.role} runs on Sonnet with read tools: ${args}`);
}
check(areas.every((a) => launches.some((l) => l.role === `reviewer-${a}`)), "each role names its area");
const ran = records(sc).filter((r) => r.kind === "run");
check(ran.length === 1 && ran[0]?.role === "reviewer-security", `only the security reviewer plays the finding: ${JSON.stringify(ran)}`);
const files = events(p).filter((e) => e.type === "ended" && typeof e.file === "string").map((e) => String(e.file));
check(new Set(files).size === files.length && files.length >= launches.length, "each launch has its own session file");
for (const f of files) check(readFileSync(join(p.dir, ".werk", f), "utf8") !== undefined, `file ${f} exists`);
finish();
