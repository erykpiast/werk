import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { formatList } from "../src/projects/list-format.ts";
import { appCopy, check, finish, killTree, need, repo, serve, tmp } from "./gk-lib.ts";

// The werk checkout: a copy of this checkout's source that is a git repository.
const app = appCopy(false);
const home = tmp("gk-home-");
const alpha = repo(tmp(), "alpha");
const file = join(home, "projects.json");
writeFileSync(file, formatList([alpha]));
const stored = readFileSync(file, "utf8");
const list = async (url: string) => (await (await fetch(`${url}/projects`)).json()) as { name: string; path: string }[];

const s = await serve(app, app.dir, { WERK_USER_DIR: home, WERK_DEV: "1" });
try {
	const l = await list(s.url);
	check(l[0]?.name === basename(app.dir), `the werk checkout is first with its plain folder name: ${JSON.stringify(l)}`);
	check(l[1]?.name === "alpha", `alpha is second: ${JSON.stringify(l)}`);
	check(l.length === 2, `two projects: ${JSON.stringify(l)}`);
	check(readFileSync(file, "utf8") === stored, "the stored project list file still holds only alpha");
	// Try to remove the checkout: the removal operations a server could offer.
	const token = (await (await fetch(`${s.url}/`)).text()).match(/name="werk-token" content="([^"]*)"/)?.[1] ?? "";
	const name = encodeURIComponent(basename(app.dir));
	const tries: [string, string, unknown][] = [
		["DELETE", `/projects/${name}`, undefined],
		["DELETE", "/projects", { path: app.dir }],
		["POST", "/projects/remove", { path: app.dir }],
	];
	const seen: string[] = [];
	let refused = false;
	for (const [method, path, body] of tries) {
		const r = await fetch(s.url + path, { method, headers: { "x-werk-token": token, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
		const t = await r.text();
		seen.push(`${method} ${path} -> ${r.status} ${t.slice(0, 50)}`);
		if ([400, 403, 409, 422].includes(r.status)) refused = true;
	}
	check(refused, `the server has a removal operation that refuses the checkout: ${seen.join(" | ")}`);
	const after = await list(s.url);
	check(after[0]?.name === basename(app.dir), "the werk checkout stays first on the list");
} finally {
	s.stop();
}
// Start again outside dev mode, from alpha.
const s2 = await serve(app, alpha, { WERK_USER_DIR: home });
try {
	const l = await list(s2.url);
	check(!l.some((e) => e.path === app.dir || e.name === basename(app.dir)), `the werk checkout is not on the list outside dev mode: ${JSON.stringify(l)}`);
	need(l.some((e) => e.name === "alpha"), "alpha is on the list");
} finally {
	s2.stop();
}
killTree(undefined);
finish();
