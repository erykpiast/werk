import { join } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { bare, baseCopy, check, finish, getJson, need, opener, runToEnd, serve, serveEnv, tmp, projectUrl } from "./bb-F-lib.ts";

const alpha = baseCopy("alpha");
const beta = bare("beta");
const home = tmp("bbF-home-");
const op = opener(tmp("bbF-open-"));
const env = serveEnv(home, { WERK_OPEN: op.program });
const s = await serve(alpha, env);
try {
	const r = await runToEnd(beta, env, ["serve", "--port", "0"], 20000);
	check(!r.timedOut && r.code === 0, `second start exits with 0, not hanging: timedOut=${r.timedOut} code=${r.code} out=${r.out}`);
	check(!/werk serves on/.test(r.out), `second start did not start a server: ${r.out}`);
	const list = await getJson(`${s.url}/projects`);
	const names = Array.isArray(list.body) ? (list.body as { name: string }[]).map((p) => p.name) : [];
	check(names.includes("alpha") && names.includes("beta"), `list shows alpha and beta: ${JSON.stringify(list.body)}`);
	const opened = existsSync(op.log) ? readFileSync(op.log, "utf8").trim().split("\n") : [];
	check(opened.length === 1 && opened[0] === projectUrl(s.port, "beta"), `recorded open is beta on the running port: ${JSON.stringify(opened)}`);
	const shape = await getJson(`${s.url}/p/beta/api/shape`);
	const index = await getJson(`${s.url}/p/beta/api/index`);
	const text = JSON.stringify(shape.body) + JSON.stringify(index.body);
	check(shape.status === 200, `beta shape answers: ${shape.status} ${text}`);
	check(/"what"/.test(text) && /"how"/.test(text), `beta map has cards what and how: ${text}`);
	need(true, "");
} finally {
	await s.stop();
}
finish();
