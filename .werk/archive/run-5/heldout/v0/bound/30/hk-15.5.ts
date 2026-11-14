import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { check, checkoutCopy, copyBase, finish, repo, serveIn, tmp } from "./hk-lib-a.ts";

const home = tmp("hk-home-");
const alpha = repo(tmp(), "alpha");
const file = join(home, "projects.json");
const stored = `${JSON.stringify([alpha], null, 2)}\n`;
writeFileSync(file, stored);
const copy = checkoutCopy();
const list = async (url: string) => (await (await fetch(`${url}/projects`)).json()) as { name: string; path: string }[];
const token = (html: string) => html.match(/<meta name="werk-token" content="([^"]*)"/)?.[1] ?? "";
// start in dev mode from the werk checkout
const s = await serveIn(copy.entry, copy.dir, { WERK_USER_DIR: home, WERK_DEV: "1" });
try {
	const l = await list(s.url);
	check(l[0]?.name === basename(copy.dir), `werk checkout first with its plain folder name: ${JSON.stringify(l)}`);
	check(l[1]?.name === "alpha" && l.length === 2, `alpha is second: ${JSON.stringify(l)}`);
	check(readFileSync(file, "utf8") === stored, "stored project list file still holds only alpha");
	const t = token(await (await fetch(`${s.url}/`)).text());
	const name = encodeURIComponent(basename(copy.dir));
	const tries: string[] = [];
	let refused = false;
	for (const [method, path, body] of [
		["DELETE", `/projects/${name}`, undefined],
		["DELETE", "/projects", { path: copy.dir }],
		["POST", "/projects/remove", { path: copy.dir }],
	] as const) {
		const r = await fetch(s.url + path, { method, headers: { "x-werk-token": t, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
		tries.push(`${method} ${path} -> ${r.status}`);
		if (r.status >= 400 && r.status !== 404 && r.status !== 405) refused = true;
	}
	check(refused, `no remove operation refused the removal of the werk checkout (no remove route): ${tries.join(" | ")}`);
	check((await list(s.url))[0]?.name === basename(copy.dir), "werk checkout stays first");
} finally {
	await s.stop();
}
const s2 = await serveIn(copy.entry, alpha, { WERK_USER_DIR: home });
try {
	const l = await list(s2.url);
	check(!l.some((e) => e.name === basename(copy.dir)), `checkout not on list outside dev mode: ${JSON.stringify(l)}`);
} finally {
	await s2.stop();
}
void copyBase;
finish();
