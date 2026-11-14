import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { ok, done, project, checkoutCopy, tmp, git } from "./lib.ts";
import { postJson, serve, tokenOf } from "./lib-g6.ts";
const app = checkoutCopy();
const host = project();
const s = await serve(app, host.dir, host.u);
const token = await tokenOf(s.url);
const base = tmp();
const first = join(base, "work", "api");
const later = join(base, "home", "me", "api");
for (const d of [first, later]) {
	mkdirSync(d, { recursive: true });
	git(d, ["init", "-q"]);
}
for (const d of [first, later]) {
	const r = await postJson(`${s.url}/projects`, token, { path: d });
	ok(r.status === 200, `add ${d}: status ${r.status} ${await r.text()}`);
}
const list = (await (await fetch(`${s.url}/projects`)).json()) as { name: string; path: string; address: string }[];
const a = list.find((e) => e.path.endsWith("/work/api"));
const b = list.find((e) => e.path.endsWith("/home/me/api"));
ok(a?.name === "api", `first project name: ${a?.name}`);
ok(b?.name === "api (me)", `later project name: ${b?.name}`);
const addr = `/p/${encodeURIComponent("api (me)")}/`;
ok(b?.address === addr, `address ${b?.address} lacks encoded name ${addr}`);
const page = await fetch(`${s.url}${addr}`);
ok(page.status === 200, `page of later project: ${page.status}`);
const again = await fetch(`${s.url}${addr}`);
ok(again.status === 200 && (await again.text()).includes("werk-token"), "reload does not open the same project");
const nope = await fetch(`${s.url}/p/nothing-here/`);
ok(nope.status >= 400, `unknown name answered ${nope.status}`);
const nopeData = await fetch(`${s.url}/p/nothing-here/api/shape`);
ok(nopeData.status >= 400, `unknown name data answered ${nopeData.status}`);
ok((await fetch(`${s.url}/projects`)).status === 200, "project list no longer answers");
done();
