import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check, finish, root } from "./lib.ts";
import { run } from "./lib-A.ts";

const h = run(["make"], root);
check(h.code === 0, `make exits 0: ${h.out}`);
const lines = h.out.split("\n").filter((l) => /^\s+[a-z0-9-]+\s+\S/.test(l));
const targets: Record<string, string> = {
	"unit tests": "test",
	"tests with coverage": "test-coverage",
	typecheck: "typecheck",
	lint: "lint",
	"end to end": "e2e",
	"run of all checks": "check",
	"fix target": "fix",
	"dev target": "dev",
};
for (const [what, t] of Object.entries(targets))
	check(lines.some((l) => l.trim().split(/\s+/)[0] === t && l.trim().split(/\s+/).length > 2), `help lists ${what} (${t}) with a description:\n${h.out}`);

// make dev with a temp user dir; it must say no server exists yet and not start one.
const home = mkdtempSync(join(tmpdir(), "werk-t2A-home-"));
const env: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("WERK_")) env[k] = v;
env.WERK_USER_DIR = home;
const proc = spawn("make", ["dev"], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
let out = "";
proc.stdout?.on("data", (c) => { out += c; });
proc.stderr?.on("data", (c) => { out += c; });
const exited = new Promise<number | null>((r) => proc.on("exit", (c) => r(c)));
const code = await Promise.race([exited, Bun.sleep(8000).then(() => "running" as const)]);
const stillRunning = code === "running";
if (stillRunning) {
	try { process.kill(-(proc.pid as number), "SIGTERM"); } catch {}
	await Promise.race([exited, Bun.sleep(3000)]);
	try { process.kill(-(proc.pid as number), "SIGKILL"); } catch {}
}
check(/no server exists yet/i.test(out), `make dev says no server exists yet: ${out}`);
check(!stillRunning && !/serves on|listening/i.test(out), `make dev started a server (running=${stillRunning}): ${out}`);
finish();
