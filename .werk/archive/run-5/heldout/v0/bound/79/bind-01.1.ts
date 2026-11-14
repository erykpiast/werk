import { spawn } from "node:child_process";
import { check, checkoutCopy, finish, stopProc, tmp } from "./bind-lib.ts";

// A clone of the checkout's files: the copy is the repository the newcomer runs make in.
const copy = checkoutCopy();
const home = tmp("werk-home-");
const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("WERK_") && !k.startsWith("GIT_"))), WERK_USER_DIR: home } as Record<string, string>;

const help = Bun.spawnSync(["make"], { cwd: copy.dir, env, stdout: "pipe", stderr: "pipe" });
const text = help.stdout.toString() + help.stderr.toString();
check(help.exitCode === 0, `make with no target exits 0: ${help.exitCode}\n${text}`);
const rows = text.split("\n").filter((l) => /^\s+\S+\s+\S/.test(l));
check(rows.length > 0 && rows.every((l) => /^\s+[a-z0-9-]+\s+\S.*/.test(l)), "every target has a one-line description");
const wanted: [string, RegExp][] = [
	["unit tests", /^\s+test\s/m],
	["tests with coverage", /^\s+test-coverage\s/m],
	["typecheck", /^\s+typecheck\s/m],
	["lint", /^\s+lint\s/m],
	["end to end", /^\s+e2e\s/m],
	["the run of all checks", /^\s+check\s/m],
	["the fix target", /^\s+fix\s/m],
	["the dev target", /^\s+dev\s/m],
	["the build of the executable", /^\s+build\s/m],
];
for (const [name, re] of wanted) check(re.test(text), `the list has ${name}\n${text}`);

// `make dev` must say that no server exists yet and start no server. It is stopped after a few seconds.
const proc = spawn("make", ["dev"], { cwd: copy.dir, env, stdio: ["ignore", "pipe", "pipe"] });
let out = "";
proc.stdout?.on("data", (c) => {
	out += c;
});
proc.stderr?.on("data", (c) => {
	out += c;
});
const ended = new Promise<void>((r) => proc.once("exit", () => r()));
await Promise.race([ended, Bun.sleep(8000)]);
const stillRunning = proc.exitCode === null;
await stopProc(proc);
check(/no server exists yet/i.test(out), `make dev says that no server exists yet: ${out}`);
check(!/serves on/.test(out) && !stillRunning, `make dev starts no server: ${out}`);
finish();
