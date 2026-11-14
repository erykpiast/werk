import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { baseCopy, check, finish, getJson, git, serve, serveEnv, tmp, tokenOf } from "./bb-F-lib.ts";

// Folders "/work/api" and "/home/me/api" as real folders under a scratch root.
const root = tmp("bbF-");
const first = baseCopy("api", join(root, "work"));
const second = baseCopy("api", join(root, "home", "me"));
const alpha = baseCopy("alpha", root);
const home = tmp("bbF-home-");
mkdirSync(home, { recursive: true });
writeFileSync(join(home, "projects.json"), `${JSON.stringify([first, second], null, 2)}\n`);
const s = await serve(alpha, serveEnv(home));
try {
	const list = await getJson(`${s.url}/projects`);
	const rows = (Array.isArray(list.body) ? list.body : []) as { name: string; path: string; address: string }[];
	const a = rows.find((r) => r.path === first);
	const b = rows.find((r) => r.path === second);
	check(a?.name === "api", `first project named "api": ${JSON.stringify(rows)}`);
	check(b?.name === "api (me)", `later project named "api (me)": ${JSON.stringify(rows)}`);
	const addr = b?.address ?? "";
	check(addr.includes(encodeURIComponent("api (me)")), `address has encoded name: ${addr}`);
	const page1 = await fetch(`${s.url}${addr}`);
	const t1 = await page1.text();
	check(page1.status === 200 && tokenOf(t1) !== "", `page opens: ${page1.status}`);
	const page2 = await fetch(`${s.url}${addr}`);
	check(page2.status === 200, `reload opens the same project: ${page2.status}`);
	const data = await getJson(`${s.url}${addr}api/shape`);
	check(data.status === 200, `data of "api (me)" answers: ${data.status}`);
	for (const path of ["/p/nothing-here/", "/p/nothing-here/api/shape", "/p/nothing-here/api/index"]) {
		const r = await fetch(`${s.url}${path}`);
		check(r.status === 404, `${path} refused: ${r.status}`);
	}
	const again = await getJson(`${s.url}/projects`);
	check(again.status === 200 && Array.isArray(again.body), `project list address still answers: ${again.status}`);
} finally {
	await s.stop();
}
finish();
