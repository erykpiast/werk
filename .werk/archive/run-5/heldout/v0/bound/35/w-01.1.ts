import { cpSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { check, cleanEnv, gitInit, root, tmp, userDir } from "./w-lib.ts";

// A scratch copy of the checkout, so `make dev` never writes into the checkout itself.
const d = tmp();
for (const n of ["Makefile", ".bun-version", "package.json", "bun.lock", "bunfig.toml", "tsconfig.json", "biome.json", "src", "scripts", "client", "tests", "playwright.config.ts"])
	cpSync(join(root, n), join(d, n), { recursive: true });
symlinkSync(join(root, "node_modules"), join(d, "node_modules"));
gitInit(d);
const env = cleanEnv({ WERK_USER_DIR: userDir, WERK_OPEN: "true" });

const help = Bun.spawnSync(["make"], { cwd: d, env, stdout: "pipe", stderr: "pipe" });
const out = help.stdout.toString() + help.stderr.toString();
check(help.exitCode === 0, "make exits 0: " + out);
const targets: [string, RegExp][] = [
	["unit tests", /^\s*test\s+\S/m],
	["tests with coverage", /^\s*(test-)?coverage\s+\S|^\s*test-coverage\s+\S/m],
	["typecheck", /^\s*typecheck\s+\S/m],
	["lint", /^\s*lint\s+\S/m],
	["end to end", /^\s*e2e\s+\S/m],
	["run of all checks", /^\s*check\s+\S/m],
	["fix", /^\s*fix\s+\S/m],
	["dev", /^\s*dev\s+\S/m],
	["build of the executable", /^\s*build\s+\S/m],
];
for (const [what, re] of targets) check(re.test(out), `the help list has ${what}\n${out}`);

// `make dev` must say that no server exists yet and must not start one. It is stopped after a few seconds.
const dev = Bun.spawn(["make", "dev"], { cwd: d, env, stdout: "pipe", stderr: "pipe" });
const timer = setTimeout(() => dev.kill("SIGKILL"), 8000);
const code = await dev.exited;
clearTimeout(timer);
try {
	Bun.spawnSync(["pkill", "-f", join(d, "src/cli/werk.ts")]);
} catch {}
const devOut = (await new Response(dev.stdout).text()) + (await new Response(dev.stderr).text());
check(/no server exists yet/i.test(devOut), "make dev says that no server exists yet: " + devOut);
check(code === 0 && !/serves on/.test(devOut), "make dev did not start a server: " + devOut);
