import { basename, join } from "node:path";
import { check, checkoutCopy, finish, killTree, project, readFileSync, startServe, writeFileSync } from "./ws-cli.ts";

const app = checkoutCopy();
const alpha = project("alpha");
const file = join(alpha.home, "projects.json");
writeFileSync(file, `${JSON.stringify([alpha.dir], null, 2)}\n`);
const stored = readFileSync(file, "utf8");
const env = { WERK_USER_DIR: alpha.home };
const list = async (url: string) => (await (await fetch(`${url}/projects`)).json()) as { name: string; path: string; dev: boolean }[];
let s1: Awaited<ReturnType<typeof startServe>> | undefined;
let s2: Awaited<ReturnType<typeof startServe>> | undefined;
try {
	// dev mode from the werk checkout
	s1 = await startServe(app, app.dir, { ...env, WERK_DEV: "1" });
	const l = await list(s1.url);
	check(l[0]?.path === app.dir && l[0]?.name === basename(app.dir), `the checkout is first with its plain folder name: ${JSON.stringify(l)}`);
	check(l[1]?.path === alpha.dir, `alpha is second: ${JSON.stringify(l)}`);
	check(readFileSync(file, "utf8") === stored, "the stored list file changed");
	// the person tries to remove the checkout from the list
	const page = await (await fetch(`${s1.url}/p/${encodeURIComponent(l[0]?.name ?? "")}/`)).text();
	const token = page.match(/<meta name="werk-token" content="([^"]*)"/)?.[1] ?? "";
	const tries: string[] = [];
	let refused = false;
	for (const [method, path, body] of [
		["DELETE", "/projects", { path: app.dir }],
		["DELETE", `/projects/${encodeURIComponent(l[0]?.name ?? "")}`, undefined],
		["POST", "/projects/remove", { path: app.dir }],
	] as const) {
		const r = await fetch(s1.url + path, { method, headers: { "x-werk-token": token, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
		tries.push(`${method} ${path} -> ${r.status}`);
		if (r.status >= 400 && r.status !== 404 && r.status !== 405) refused = true;
	}
	check(refused, `no removal operation refused the removal of the checkout (the server has no removal route): ${tries.join(" | ")}`);
	const after = await list(s1.url);
	check(after[0]?.path === app.dir, "the checkout stays first");
	killTree(s1.proc);
	await Bun.sleep(500);
	// again, outside dev mode
	s2 = await startServe(app, alpha.dir, env);
	const l2 = await list(s2.url);
	check(!l2.some((e) => e.path === app.dir), `the checkout is on the list outside dev mode: ${JSON.stringify(l2)}`);
} finally {
	killTree(s1?.proc);
	killTree(s2?.proc);
}
finish();
