import { cpSync } from "node:fs";
import { join } from "node:path";
import { check, checkoutCopy, root, tmp } from "./w-lib.ts";
const run = (args: string[], timeout = 20000, cwd = root) => {
	const p = Bun.spawnSync(args, { cwd, env: { ...process.env, WERK_USER_DIR: join(tmp(), "user") }, stdout: "pipe", stderr: "pipe", timeout });
	return { code: p.exitCode, killed: p.killed, out: p.stdout.toString() + p.stderr.toString() };
};
const h = run(["make"]);
check(h.code === 0, "make exits 0: " + h.out);
const want: Record<string, string> = {
	test: "unit tests", "test-coverage": "coverage", typecheck: "typecheck", lint: "lint", e2e: "end to end",
	check: "all checks", fix: "fix", dev: "dev", build: "executable",
};
for (const t of Object.keys(want)) check(new RegExp(`^\\s*${t}\\s+\\S`, "m").test(h.out), `help lists target ${t} with a description\n${h.out}`);
// make dev runs in a copy of the checkout so a started server never writes into the real one.
const copy = checkoutCopy();
cpSync(join(root, "Makefile"), join(copy, "Makefile"));
const dev = run(["make", "dev"], 8000, copy);
check(/no server exists yet/i.test(dev.out), "make dev says no server exists yet: " + dev.out);
check(!dev.killed && !/serves on/i.test(dev.out), "make dev started a server: " + dev.out);
