import { join } from "node:path";
import { addProject, check, gitRepo, projects, serve, tmp } from "./w-lib.ts";

const base = tmp();
const alpha = gitRepo(join(base, "alpha"));
const first = gitRepo(join(base, "work", "api"));
const later = gitRepo(join(base, "home", "me", "api"));
const s = await serve(alpha, join(base, "user"));
try {
	check((await addProject(s.url, first)).ok, "add first api");
	check((await addProject(s.url, later)).ok, "add later api");
	const list = await projects(s.url);
	const names = list.map((e) => e.name);
	check(names.includes("api") && names.includes("api (me)"), "names api and api (me): " + names);
	check(list.find((e) => e.name === "api")?.path === first, "first project is named api");
	const l = list.find((e) => e.name === "api (me)");
	check(l?.path === later, "later project is named api (me)");
	check(String(l.address).includes(encodeURIComponent("api (me)")), "address has the encoded name: " + l.address);
	const page = await fetch(s.url + l.address);
	check(page.status === 200, "page opens: " + page.status);
	const again = await fetch(s.url + l.address);
	check(again.status === 200, "reload opens the same project: " + again.status);
	for (const path of ["/p/nothing-here/", "/p/nothing-here/card/what"]) {
		const r = await fetch(s.url + path);
		check(r.status >= 400, `${path} is refused, got ${r.status}`);
	}
	const lr = await fetch(s.url + "/projects");
	check(lr.status === 200, "project list still answers");
} finally {
	s.stop();
}
