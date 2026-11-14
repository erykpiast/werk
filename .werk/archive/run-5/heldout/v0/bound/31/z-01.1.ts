import { check, root } from "./z-lib.ts";

const run = (args: string[]) => {
	const p = Bun.spawnSync(args, {
		cwd: root,
		stdout: "pipe",
		stderr: "pipe",
		timeout: 120000,
	});
	return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() };
};

const help = run(["make"]);
check(help.code === 0, `make exits ${help.code}\n${help.out}`);
const targets: [string, RegExp][] = [
	["unit tests", /^\s*test\s+\S/m],
	["tests with coverage", /^\s*test-coverage\s+\S/m],
	["typecheck", /^\s*typecheck\s+\S/m],
	["lint", /^\s*lint\s+\S/m],
	["end to end", /^\s*e2e\s+\S/m],
	["all checks", /^\s*check\s+\S/m],
	["fix", /^\s*fix\s+\S/m],
	["dev", /^\s*dev\s+\S/m],
	["build of the executable", /^\s*build\s+\S/m],
];
const missing = targets
	.filter(([, re]) => !re.test(help.out))
	.map(([name]) => name);
check(
	missing.length === 0,
	`help does not list: ${missing.join(", ")}\n${help.out}`,
);

const dev = run(["make", "dev"]);
check(
	/no server exists yet/i.test(dev.out),
	"make dev does not say that no server exists yet:\n" + dev.out,
);
