import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { serve, tokenOf } from "./t9-d-lib.ts";
import { done, ok, tmp } from "./t9-lib.ts";

const u = tmp();
const start = tmp(); // not a repository: the server starts with an empty list
const root = tmp();
const first = join(root, "work", "api");
const second = join(root, "home", "me", "api");
for (const d of [first, second]) {
	mkdirSync(d, { recursive: true });
	Bun.spawnSync(["git", "init", "-q", d]);
}
const s = await serve(start, { WERK_USER_DIR: u });
try {
	const token = await tokenOf(s.url);
	const add = async (path: string) =>
		fetch(`${s.url}/projects`, { method: "POST", headers: { "x-werk-token": token, "content-type": "application/json" }, body: JSON.stringify({ path }) });
	ok((await add(first)).status === 200, "the first folder is added");
	ok((await add(second)).status === 200, "the later folder is added");
	const list = (await (await fetch(`${s.url}/projects`)).json()) as { name: string; path: string; address: string }[];
	ok(list.length === 2, `two projects: ${JSON.stringify(list)}`);
	ok(list[0]?.name === "api", `the first project is named api: ${list[0]?.name}`);
	ok(list[1]?.name === "api (me)", `the later project is named "api (me)": ${list[1]?.name}`);
	const addr = list[1]?.address ?? "";
	ok(addr.includes(encodeURIComponent("api (me)")), `the address has the encoded name: ${addr}`);
	const page = await fetch(`${s.url}${addr}`);
	ok(page.status === 200, `the page opens: ${page.status}`);
	const reload = await fetch(`${s.url}${addr}`);
	ok(reload.status === 200 && (await reload.text()).includes("werk-token"), "a reload opens the same project");
	const bad = await fetch(`${s.url}/p/nothing-here/`);
	ok(bad.status >= 400 && bad.status < 500, `an unknown name is refused: ${bad.status}`);
	const bad2 = await fetch(`${s.url}/p/nothing-here/api/shape`);
	ok(bad2.status >= 400 && bad2.status < 500, `data for an unknown name is refused: ${bad2.status}`);
	const after = await fetch(`${s.url}/projects`);
	ok(after.status === 200, "the project list address still answers");
} finally {
	await s.stop();
}
done();
