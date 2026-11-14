import { existsSync, readFileSync } from "node:fs";
import { check, finish, opener, repo, runToEnd, serve, serveEnv, tmp } from "./lib.ts";

const base = tmp("werk-e151-");
const home = tmp("werk-e151h-");
const alpha = repo(base, "alpha");
const beta = repo(base, "beta", "main", false);
const open = opener(tmp("werk-e151o-"));
const env = serveEnv(home, { WERK_OPEN: open.program });
const s = await serve(alpha, env);
try {
	const second = await runToEnd(beta, env, ["serve", "--port", "0"]);
	check(!second.timedOut && second.code === 0, `second start exits 0: ${JSON.stringify(second)}`);
	check(!/serves on/.test(second.out), `second start starts no second server: ${second.out}`);
	const list = (await (await fetch(`${s.url}/projects`)).json()) as { name: string }[];
	const names = list.map((e) => e.name);
	check(names.includes("alpha") && names.includes("beta"), `list shows alpha and beta: ${JSON.stringify(list)}`);
	await Bun.sleep(500);
	const opened = existsSync(open.log) ? readFileSync(open.log, "utf8").split("\n").filter(Boolean) : [];
	check(opened.includes(`${s.url}/p/beta/`), `recorded open is ${s.url}/p/beta/: ${opened.join(" | ")}`);
	const idx = await fetch(`${s.url}/p/beta/api/index`);
	const text = await idx.text();
	check(idx.status === 200 && /\bwhat\b/.test(text) && /\bhow\b/.test(text), `beta opens with an empty map with cards what and how: ${idx.status} ${text.slice(0, 400)}`);
	const shape = await (await fetch(`${s.url}/p/beta/api/shape`)).text();
	check(/\bwhat\b/.test(shape) && /\bhow\b/.test(shape), `shape has what and how: ${shape.slice(0, 400)}`);
} finally { await s.stop(); }
finish();
