import { join } from "node:path";
import { project, werkIn } from "./hd-lib.ts";
import { appCopy, check, finish, need, killTree, projectList, repo, startServe, tmp, tokenOf, waitListening, post } from "./hd-lib-G.ts";

const app = appCopy();
const alpha = project("alpha");
const root = tmp("hd-names-");
const first = repo(join(root, "work"), "api");
const later = repo(join(root, "home", "me"), "api");
need(werkIn(later, { WERK_USER_DIR: alpha.home }, "init").code === 0, "init later");
const s = startServe(app, alpha.dir, { WERK_USER_DIR: alpha.home });
try {
	await waitListening(s);
	const token = tokenOf(await (await fetch(`${s.url}/`)).text()) as string;
	for (const f of [first, later]) {
		const r = await post(s.url, "/projects", token, { path: f });
		need(r.status === 200, `add ${f}: ${r.status}`);
	}
	const list = await projectList(s.url);
	const a = list.find((e) => e.path === first);
	const b = list.find((e) => e.path === later);
	check(a?.name === "api", `first named: ${a?.name}`);
	check(b?.name === "api (me)", `later named: ${b?.name}`);
	need(b, "later listed");
	check(b.address.includes(encodeURIComponent("api (me)")), `address ${b.address}`);
	const page1 = await fetch(`${s.url}${b.address}`);
	check(page1.status === 200, `open later: ${page1.status}`);
	const idx1 = await (await fetch(`${s.url}${b.address}api/index`)).text();
	const page2 = await fetch(`${s.url}${b.address}`);
	const idx2 = await (await fetch(`${s.url}${b.address}api/index`)).text();
	check(page2.status === 200 && idx1 === idx2 && idx1.includes('"what"'), `a reload opens the same project (the later one has a map): ${idx1}`);
	// the address resolves to the later project and not the first: lock files show which project is held
	const nothing = await fetch(`${s.url}/p/${encodeURIComponent("nothing-here")}/`);
	check(nothing.status >= 400 && nothing.status < 500, `nothing-here page: ${nothing.status}`);
	const nothingData = await fetch(`${s.url}/p/${encodeURIComponent("nothing-here")}/api/index`);
	check(nothingData.status >= 400 && nothingData.status < 500, `nothing-here data: ${nothingData.status}`);
	const again = await fetch(`${s.url}/projects`);
	check(again.status === 200 && Array.isArray(await again.json()), "project list address answers");
} finally {
	killTree(s.proc);
}
finish();
