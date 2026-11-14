import { run, scratch, check } from "./lib.ts";
const d = scratch();
const h = run(["make"], d);
check(h.code === 0, "make exits 0: " + h.out);
const lines = h.out.split("\n").filter((l) => l.trim());
const want: [string, string][] = [
	["unit tests", "test"], ["coverage", "test-coverage"], ["typecheck", "typecheck"], ["lint", "lint"],
	["e2e", "e2e"], ["all checks", "check"], ["fix", "fix"], ["dev", "dev"], ["build", "build"],
];
for (const [what, t] of want) {
	check(lines.some((l) => new RegExp(`^\\s*${t}\\s{1,}\\S`).test(l)), `help lists ${what} target '${t}' with a description\n${h.out}`);
}
const dev = run(["make", "dev"], d);
check(/no server exists yet/i.test(dev.out), "dev says no server: " + dev.out);
check(dev.code !== undefined, "dev ended");
