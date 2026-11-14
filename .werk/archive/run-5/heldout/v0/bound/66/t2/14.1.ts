// No test route exists in the product; the real changing route POST /projects is used (it adds a project folder to the list).
import { check, finish, repo, tmp, serve, serveEnv, tokenOf } from "./lib.ts";

const proj = repo(tmp("werk-e141-"), "proj");
const other = repo(tmp("werk-e141o-"), "other");
const home = tmp("werk-e141h-");
const s = await serve(proj, serveEnv(home));
try {
	check(/127\.0\.0\.1/.test(s.output()), "server listens on a loopback address");
	const names = async () => ((await (await fetch(`${s.url}/projects`)).json()) as { name: string }[]).map((p) => p.name);
	const before = await names();
	const body = JSON.stringify({ path: other });
	const r1 = await fetch(`${s.url}/projects`, { method: "POST", body, headers: { "content-type": "application/json" } });
	check(r1.status >= 400, `request without token refused: ${r1.status}`);
	check(JSON.stringify(await names()) === JSON.stringify(before), "state changed without token");
	const token = tokenOf(await (await fetch(`${s.url}/`)).text());
	check(token.length > 10, "token read from the page");
	const r2 = await fetch(`${s.url}/projects`, { method: "POST", body, headers: { "content-type": "application/json", "x-werk-token": token } });
	check(r2.status === 200, `request with token succeeds: ${r2.status} ${await r2.text()}`);
	check((await names()).length === before.length + 1, "state changed with token");
	check(!s.output().includes(token), "server log holds the token");
} finally { await s.stop(); }
finish();
