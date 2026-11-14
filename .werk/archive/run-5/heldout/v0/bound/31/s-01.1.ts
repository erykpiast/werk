import { check, root, run } from "./lib.ts";
// Step 01.1: help lists every target; dev says no server exists yet and starts none.
const h = run(["make"], root);
check(h.code === 0, "make exits 0: " + h.out);
const wanted: Record<string, string> = {
	"unit tests": "test",
	"tests with coverage": "test-coverage",
	typecheck: "typecheck",
	lint: "lint",
	"end to end": "e2e",
	"run of all checks": "check",
	"fix target": "fix",
	"dev target": "dev",
	"build of the executable": "build",
};
const missing: string[] = [];
for (const [what, t] of Object.entries(wanted)) {
	if (!new RegExp(`^\\s*${t}\\s+\\S`, "m").test(h.out)) missing.push(`${what} (${t})`);
}
check(missing.length === 0, "help lacks: " + missing.join(", ") + "\n" + h.out);
const dev = run(["make", "dev"], root);
check(/no server exists yet/i.test(dev.out), "dev says no server: " + dev.out);
check(!/listening|http:\/\//i.test(dev.out), "dev started a server: " + dev.out);
