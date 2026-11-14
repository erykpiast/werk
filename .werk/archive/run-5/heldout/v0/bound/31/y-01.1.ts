import { root } from "./lib.ts";
import { expectThat, finish } from "./y-lib.ts";

const run = (args: string[]) => {
	const p = Bun.spawnSync(args, { cwd: root, stdout: "pipe", stderr: "pipe", timeout: 120000 });
	return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() };
};
const help = run(["make"]);
expectThat(help.code === 0, "make exits 0: " + help.out);
const wanted: Record<string, RegExp> = {
	"unit tests": /^\s*test\s+\S/m,
	"tests with coverage": /^\s*test-coverage\s+\S/m,
	typecheck: /^\s*typecheck\s+\S/m,
	lint: /^\s*lint\s+\S/m,
	"end to end": /^\s*e2e\s+\S/m,
	"all checks": /^\s*check\s+\S/m,
	fix: /^\s*fix\s+\S/m,
	dev: /^\s*dev\s+\S/m,
	"build of the executable": /^\s*build\s+\S/m,
};
for (const [name, re] of Object.entries(wanted)) expectThat(re.test(help.out), `help lacks ${name}\n${help.out}`);
const dev = run(["make", "dev"]);
expectThat(/no server exists yet/i.test(dev.out), "make dev does not say no server exists yet: " + dev.out);
expectThat(!/listening|http:\/\//i.test(dev.out), "make dev started a server: " + dev.out);
finish();
