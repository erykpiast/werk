import { check, tmp, root } from "./y-lib.ts";
const run = (a: string[]) => {
	const p = Bun.spawnSync(a, { cwd: root, stdout: "pipe", stderr: "pipe" });
	return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() };
};
const h = run(["make"]);
check(h.code === 0, "make exits 0: " + h.out);
const lines = h.out.split("\n").filter((l) => /^\s+[a-z0-9-]+\s+\S/.test(l));
const names = lines.map((l) => l.trim().split(/\s+/)[0]);
const wanted: [string, RegExp][] = [
	["unit tests", /^test$/],
	["tests with coverage", /coverage/],
	["typecheck", /^typecheck$/],
	["lint", /^lint$/],
	["end to end", /^e2e$/],
	["run of all checks", /^check$/],
	["fix", /^fix$/],
	["dev", /^dev$/],
	["build of the executable", /^build/],
];
for (const [what, re] of wanted) check(names.some((n) => re.test(n)), `help lacks ${what}; targets: ${names.join(", ")}\n${h.out}`);
const dev = run(["make", "dev"]);
check(/no server exists yet/i.test(dev.out), "dev does not say no server exists yet: " + dev.out);
void tmp;
