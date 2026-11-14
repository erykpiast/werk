import { spawn } from "node:child_process";
import { check, finish, need } from "./hd-lib";
import { checkoutCopy, run } from "./hd-lib-A";

const dir = checkoutCopy();
const help = run(dir, ["make"]);
need(help.code === 0, `make failed: ${help.all}`);
console.log(help.out);
const lines = help.out.split("\n").filter((l) => l.trim());
check(lines.length >= 8 && lines.every((l) => /^\s+[a-z0-9-]+\s+\S/.test(l)), "every line is a target with a one-line description");
for (const [t, what] of [["test", "unit tests"], ["test-coverage", "coverage"], ["typecheck", "typecheck"], ["lint", "lint"], ["e2e", "end to end"], ["check", "all checks"], ["fix", "fix"], ["dev", "dev"]] as const)
	check(new RegExp(`^\\s+${t}\\s+\\S`, "m").test(help.out), `help lists ${what} (${t})`);

// make dev: bounded run in its own process group, always killed.
const proc = spawn("make", ["dev"], { cwd: dir, detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, CI: "true", WERK_USER_DIR: dir } as Record<string, string> });
let out = "";
proc.stdout?.on("data", (c) => { out += c; });
proc.stderr?.on("data", (c) => { out += c; });
let exited = false;
proc.on("exit", () => { exited = true; });
const t0 = Date.now();
while (!exited && Date.now() - t0 < 8000) await Bun.sleep(100);
const stillRunning = !exited;
try { process.kill(-(proc.pid as number), "SIGTERM"); } catch {}
await Bun.sleep(500);
try { process.kill(-(proc.pid as number), "SIGKILL"); } catch {}
console.log("make dev output:", out, "still running after 8s:", stillRunning);
check(/no server/i.test(out), "make dev output says that no server exists yet");
check(!stillRunning && !/serves on|listening/i.test(out), "make dev does not start a server");
finish();
