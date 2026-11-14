import { check } from "./w-lib.ts";
import { addProject, folder, machine, projectList, startServer } from "./w-lib15.ts";
const m = machine();
const alpha = folder("alpha");
const first = folder("api", ["work"]);
const later = folder("api", ["home", "me"]);
const s = await startServer(alpha, m);
check((await addProject(s.url, first)).status === 200, "add first api");
check((await addProject(s.url, later)).status === 200, "add later api");
const list = await projectList(s.url);
const apis = list.filter((p) => p.path === first || p.path === later);
check(apis[0]?.path === first && apis[0]?.name === "api", "first is named api: " + JSON.stringify(list));
check(apis[1]?.path === later && apis[1]?.name === "api (me)", "later is named api (me): " + JSON.stringify(list));
const address = apis[1]?.address as string;
check(address.includes(encodeURIComponent("api (me)")), "the address carries the encoded name: " + address);
const page = await fetch(s.url + address);
check(page.status === 200, "opens: " + page.status);
check((await fetch(s.url + address)).status === 200, "a reload opens the same project");
for (const path of ["/p/nothing-here/", "/p/nothing-here/card/what"]) {
	const r = await fetch(s.url + path);
	check(r.status >= 400, `${path} refused, got ${r.status}`);
}
check((await fetch(`${s.url}/projects`)).status === 200, "the project list address still answers");
s.stop();
