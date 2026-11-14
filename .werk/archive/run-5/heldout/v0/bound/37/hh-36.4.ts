import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { check, finish, need, records, script, ticketProject, FAKE_BIN } from "./hh-lib35.ts";
const p = ticketProject();
const sc = script(p, { binder: [[]] });
// the held-out binding runs from a process that holds the settings that name the project
const r = Bun.spawnSync(["bun", "--preload", join(import.meta.dir, "../scripts/verbs-plugin.ts"), join(import.meta.dir, "../src/cli/werk.ts"), "bind"], {
	cwd: p.dir,
	env: { ...process.env, WERK_LOG: p.mapLog, WERK_USER_DIR: p.home, WERK_FAKE_SCRIPT: sc, PATH: `${FAKE_BIN}:${process.env.PATH}` } as Record<string, string>,
	stdout: "pipe",
	stderr: "pipe",
	timeout: 120000,
});
const all = r.stdout.toString() + r.stderr.toString();
need(!/unknown verb/.test(all), `the command line has an operation that starts the binder: ${all.split("\n")[0]}`);
const l = records(sc).find((x) => x.role === "binder" && x.kind === "launch");
need(l, `the run starts the binder: ${all}`);
check(/sonnet/.test((l?.args as string[]).join(" ")), "Sonnet model");
const env = l?.env as Record<string, string>;
check(env.WERK_LOG === undefined && env.WERK_USER_DIR === undefined, `none of the settings that name the project: ${JSON.stringify(env)}`);
appendFileSync(join(p.home, ".keep"), "");
finish();
