import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { appCopy, done, git, ok, tmp } from "./q-lib.ts";
import { cleanup, projectList, serve, token } from "./q-lib15.ts";
const t = tmp();
const first = join(t, "work", "api"), later = join(t, "home", "me", "api");
for (const d of [first, later]) { mkdirSync(d, { recursive: true }); git(d, ["init", "-q", "-b", "main"]); }
const alpha = appCopy();
const s = await serve(alpha, tmp());
const tok = await token(s.url);
for (const d of [first, later]) {
	const r = await fetch(`${s.url}/projects`, { method: "POST", headers: { "x-werk-token": tok, "content-type": "application/json" }, body: JSON.stringify({ path: d }) });
	ok(r.status === 200, "add " + d + ": " + r.status);
}
const list = await projectList(s.url);
const a = list.find((p) => p.path === first), b = list.find((p) => p.path === later);
ok(a?.name === "api", "the first project is named api: " + a?.name);
ok(b?.name === "api (me)", "the later project is named api (me): " + b?.name);
ok(!!b?.address.includes(encodeURIComponent("api (me)")), "the address contains the encoded name: " + b?.address);
const p1 = await fetch(`${s.url}${b?.address}`);
const p2 = await fetch(`${s.url}${b?.address}`);
ok(p1.status === 200 && p2.status === 200, "the page opens and opens again: " + p1.status + " " + p2.status);
for (const path of ["/p/nothing-here/", "/p/nothing-here/data"]) {
	const r = await fetch(`${s.url}${path}`);
	ok(r.status >= 400 && r.status < 500, `a request for ${path} is refused: ${r.status}`);
}
ok((await fetch(`${s.url}/projects`)).status === 200, "the project list address still answers");
await s.stop();
cleanup();
done();
