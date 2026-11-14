import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { check, gitRepo, opener, projects, serve, spawnWerk, tmp } from "./w-lib.ts";

const base = tmp();
const alpha = gitRepo(join(base, "alpha"));
const beta = gitRepo(join(base, "beta"));
const userDir = join(base, "user");
const o = opener(base);
const s = await serve(alpha, userDir, { WERK_OPEN: o.script });
try {
	const p = spawnWerk(beta, ["serve"], { WERK_USER_DIR: userDir, WERK_OPEN: o.script }, 30000);
	const out = p.stdout.toString() + p.stderr.toString();
	check(p.exitCode === 0, `second start exits 0 without serving, got ${p.exitCode} (killed: ${p.killed}): ${out}`);
	const list = await projects(s.url);
	const names = list.map((e) => e.name);
	check(names.includes("alpha") && names.includes("beta"), "list shows alpha and beta: " + JSON.stringify(list));
	check(existsSync(o.record), "browser opener recorded nothing: " + out);
	const opened = readFileSync(o.record, "utf8").trim();
	check(opened === `${s.url}/p/beta/`, `recorded open is ${s.url}/p/beta/, got ${opened}`);
	const log = join(beta, ".werk/log.jsonl");
	check(existsSync(log), "project beta has no map log after it was opened");
	const text = readFileSync(log, "utf8");
	check(text.includes('"id":"what"') && text.includes('"id":"how"'), "beta map has what and how: " + text);
} finally {
	s.stop();
}
