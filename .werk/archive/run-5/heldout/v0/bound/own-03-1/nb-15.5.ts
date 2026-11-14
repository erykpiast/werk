// 15.5: dev mode lists the werk checkout first, never stores it, and refuses to remove it.
import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { check, checkoutCopy, finish, project, serve } from "./nb-lib.ts";

const alpha = project();
const file = join(alpha.home, "projects.json");
writeFileSync(file, JSON.stringify([alpha.dir]));
const stored = readFileSync(file, "utf8");
const app = checkoutCopy();
const list = async (url: string) => (await (await fetch(`${url}/projects`)).json()) as { name: string; path: string }[];
const s = await serve(app.dir, { ...alpha.env, WERK_DEV: "1" }, app.entry, app.plugin);
let s2: Awaited<ReturnType<typeof serve>> | undefined;
try {
	const l = await list(s.url);
	check(l[0]?.path === app.dir && l[0]?.name === basename(app.dir), `checkout first with plain folder name: ${JSON.stringify(l)}`);
	check(l[1]?.path === alpha.dir, `alpha second: ${JSON.stringify(l)}`);
	check(readFileSync(file, "utf8") === stored, "the stored list file changed");
	const token = (await (await fetch(`${s.url}/`)).text()).match(/<meta name="werk-token" content="([^"]*)"/)?.[1] ?? "";
	const attempts: string[] = [];
	let refused = false;
	for (const [method, path, body] of [
		["DELETE", "/projects", { path: app.dir }],
		["DELETE", `/projects/${encodeURIComponent(basename(app.dir))}`, undefined],
		["POST", "/projects/remove", { path: app.dir }],
	] as const) {
		const r = await fetch(s.url + path, { method, headers: { "x-werk-token": token, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
		attempts.push(`${method} ${path} -> ${r.status}`);
		if (r.status >= 400 && r.status !== 404 && r.status !== 405) refused = true;
	}
	check(refused, `no removal operation exists that refuses the request: ${attempts.join(" | ")}`);
	check((await list(s.url))[0]?.path === app.dir, "the checkout stays first");
	await s.stop();
	s2 = await serve(alpha.dir, alpha.env, app.entry, app.plugin);
	check(!(await list(s2.url)).some((e) => e.path === app.dir), "the checkout is on the list outside dev mode");
} finally {
	await s.stop();
	await s2?.stop();
}
finish();
