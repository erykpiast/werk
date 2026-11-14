import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addProject, check, projects, repo, serve, tmp } from "./w-lib15.ts";
const userDir = tmp();
const env = { WERK_USER_DIR: userDir, WERK_OPEN: "true" };
const base = tmp();
const first = repo("api", join(base, "work"));
const later = repo("api", join(base, "home", "me"));
const host = repo("host");
const s = await serve(host, env);
try {
	check((await addProject(s, first)).status === 200, "add first");
	check((await addProject(s, later)).status === 200, "add later");
	const list = await projects(s);
	const f = list.find((e) => e.path === first);
	const l = list.find((e) => e.path === later);
	check(f?.name === "api", "first is api: " + JSON.stringify(list));
	check(l?.name === "api (me)", "later is api (me): " + JSON.stringify(list));
	check(l!.address.includes(encodeURIComponent("api (me)")), "address has the encoded name: " + l!.address);
	const page = await fetch(s.url + l!.address);
	check(page.status === 200, "page opens: " + page.status);
	const again = await fetch(s.url + l!.address);
	check(again.status === 200, "a reload opens the same project");
	for (const path of ["/p/nothing-here/", "/p/nothing-here/cards/what", "/p/nothing-here/shape"]) {
		const r = await fetch(s.url + path);
		check(r.status >= 400 && r.status < 500, `${path} refused, got ${r.status}`);
	}
	const lr = await fetch(s.url + "/projects");
	check(lr.status === 200, "project list still answers");
} finally {
	s.stop();
}
