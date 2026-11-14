import { basename, join } from "node:path";
import { project } from "./hb2-lib.ts";
import { appCopy, check, finish, need, killTree, projectList, readFileSync, startServe, tokenOf, waitListening, writeFileSync, until } from "./hb2-libG.ts";

const app = appCopy();
const alpha = project("alpha");
const file = join(alpha.home, "projects.json");
writeFileSync(file, JSON.stringify([alpha.dir]));
const stored = readFileSync(file, "utf8");
const env = { WERK_USER_DIR: alpha.home };
const s = startServe(app, app.dir, { ...env, WERK_DEV: "1" });
let s2: ReturnType<typeof startServe> | undefined;
try {
	await waitListening(s);
	const list = await projectList(s.url);
	check(list.length === 2, `two projects: ${JSON.stringify(list)}`);
	check(list[0]?.path === app.dir && list[0]?.name === basename(app.dir), `checkout first with its plain folder name: ${JSON.stringify(list[0])}`);
	check(list[1]?.path === alpha.dir, `alpha second: ${JSON.stringify(list[1])}`);
	check(readFileSync(file, "utf8") === stored, "stored list file changed");
	// the person tries to remove the checkout: a request to remove it with the page's token
	const token = tokenOf(await (await fetch(`${s.url}/`)).text()) as string;
	const attempts: string[] = [];
	let refused = false;
	for (const [method, path, body] of [
		["DELETE", "/projects", { path: app.dir }],
		["DELETE", `/projects/${encodeURIComponent(basename(app.dir))}`, undefined],
		["POST", "/projects/remove", { path: app.dir }],
	] as const) {
		const r = await fetch(s.url + path, { method, headers: { "x-werk-token": token, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
		const t = await r.text();
		attempts.push(`${method} ${path} -> ${r.status} ${t.slice(0, 60)}`);
		if (r.status >= 400 && r.status !== 404 && r.status !== 405) refused = true;
	}
	check(refused, `no removal operation refused the request (no remove route): ${attempts.join(" | ")}`);
	const after = await projectList(s.url);
	check(after[0]?.path === app.dir, "checkout stays first");
	killTree(s.proc);
	await until(() => s.proc.exitCode !== null || true, 100);
	// start again outside dev mode (in the project folder alpha)
	s2 = startServe(app, alpha.dir, env);
	await waitListening(s2, 30000);
	const list2 = await projectList(s2.url);
	check(!list2.some((e) => e.path === app.dir), `checkout on the list outside dev mode: ${JSON.stringify(list2)}`);
	need(true, "");
} finally {
	killTree(s.proc);
	killTree(s2?.proc);
}
finish();
