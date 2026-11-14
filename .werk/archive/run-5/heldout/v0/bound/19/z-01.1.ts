import { check, root } from "./z-lib.ts";
const run = (args: string[]) => {
	const p = Bun.spawnSync(args, { cwd: root, stdout: "pipe", stderr: "pipe" });
	return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() };
};
const h = run(["make"]);
check(h.code === 0, "make exits 0: " + h.out);
for (const t of ["test", "test-coverage", "typecheck", "lint", "e2e", "check", "fix", "dev", "build"]) {
	check(new RegExp(`^\\s*${t}\\s+\\S`, "m").test(h.out), `help lists target ${t} with a description\n${h.out}`);
}
const dev = run(["make", "dev"]);
check(/no server exists yet/i.test(dev.out), "make dev says no server exists yet: " + dev.out);
check(!/listening|serves on/i.test(dev.out), "make dev started a server: " + dev.out);
