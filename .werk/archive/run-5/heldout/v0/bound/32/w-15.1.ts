import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { check, opener, projects, repo, serve, serveOnce, tmp } from "./w-lib15.ts";
const userDir = tmp();
const op = opener();
const env = { WERK_USER_DIR: userDir, WERK_OPEN: op.program };
const alpha = repo("alpha");
const beta = repo("beta");
const s = await serve(alpha, env);
try {
	const r = serveOnce(beta, env);
	check(r.code === 0, "second start exits 0 without a second server, got " + r.code + r.out);
	check(!/serves on/.test(r.out), "second start started a server: " + r.out);
	const list = await projects(s);
	check(list.some((e) => e.name === "alpha") && list.some((e) => e.name === "beta"), "list has alpha and beta: " + JSON.stringify(list));
	const b = list.find((e) => e.name === "beta")!;
	await Bun.sleep(500);
	const opened = op.opened();
	check(opened.includes(`${s.url}${b.address}`), `browser open is beta's address on port ${s.port}: ${JSON.stringify(opened)} vs ${b.address}`);
	const page = await fetch(s.url + b.address);
	check(page.status === 200, "beta page opens: " + page.status);
	const log = join(beta, ".werk/log.jsonl");
	check(existsSync(log), "beta has a map (.werk/log.jsonl)");
	const ids = readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l).id);
	check(ids.length === 2 && ids.includes("what") && ids.includes("how"), "beta map has only what and how: " + ids);
} finally {
	s.stop();
}
