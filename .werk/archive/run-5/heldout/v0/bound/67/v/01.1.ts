// Step 01.1: `make` lists every target; `make dev` says no server exists yet and starts none.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { done, ok, tmp } from "./lib.ts";
import { make, makeCopy } from "./lib-g1.ts";

const dir = makeCopy();
const help = make(dir, []);
ok(help.code === 0, `make exits 0: ${help.out}`);
const targets = [...readFileSync(join(dir, "Makefile"), "utf8").matchAll(/^([a-z0-9-]+):.*## (.+)$/gm)];
ok(targets.length >= 8, "the Makefile has described targets");
for (const [, name] of targets) {
	ok(new RegExp(`^\\s*${name}\\s+\\S`, "m").test(help.out), `help lists target ${name} with a description:\n${help.out}`);
}
for (const t of ["test", "test-coverage", "typecheck", "lint", "e2e", "check", "fix", "dev"]) {
	ok(new RegExp(`^\\s*${t}\\s+\\S`, "m").test(help.out), `help lists ${t}:\n${help.out}`);
}

// `make dev`: run it in its own process group and stop it after a few seconds, whatever it does.
const outFile = join(tmp(), "dev.out");
const proc = Bun.spawn(["sh", "-c", `make dev > "${outFile}" 2>&1`], {
	cwd: dir,
	env: { ...process.env, WERK_USER_DIR: tmp(), WERK_OPEN: "true" } as Record<string, string>,
	detached: true,
});
let exited = false;
void proc.exited.then(() => {
	exited = true;
});
for (let i = 0; i < 60 && !exited; i++) await Bun.sleep(100);
const stillRunning = !exited;
try {
	process.kill(-proc.pid, "SIGKILL");
} catch {}
const dev = readFileSync(outFile, "utf8");
ok(/no server exists yet/i.test(dev), `make dev says that no server exists yet: ${dev}`);
ok(!stillRunning && !/listening|http:\/\/|localhost:\d+/i.test(dev), `make dev starts no server (still running: ${stillRunning}): ${dev}`);
done();
