import { check, root, run } from "./lib.ts";
// Runs make from the checkout root: help only reads the Makefile and dev starts nothing.
const h = run(["make"], root);
check(h.code === 0, "make exits 0: " + h.out);
const wanted: Record<string, string> = {
	"unit tests": "test",
	"coverage": "test-coverage",
	"typecheck": "typecheck",
	"lint": "lint",
	"end to end": "e2e",
	"all checks": "check",
	"fix": "fix",
	"dev": "dev",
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
