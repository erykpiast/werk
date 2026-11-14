import { check, finish, repo, serve, serveEnv, tmp, tokenOf } from "./lib.ts";

const t1 = tmp("werk-e153a-");
const t2 = tmp("werk-e153b-");
const first = repo(`${t1}/work`, "api");
const later = repo(`${t2}/home/me`, "api");
const s = await serve(first, serveEnv(tmp("werk-e153h-")));
try {
	const token = tokenOf(await (await fetch(`${s.url}/`)).text());
	const add = await fetch(`${s.url}/projects`, { method: "POST", headers: { "x-werk-token": token, "content-type": "application/json" }, body: JSON.stringify({ path: later }) });
	const added = (await add.json()) as { name: string; address: string };
	check(add.status === 200, `adding later folder: ${add.status} ${JSON.stringify(added)}`);
	const list = (await (await fetch(`${s.url}/projects`)).json()) as { name: string; path: string }[];
	check(list[0]?.name === "api", `first project is api: ${JSON.stringify(list)}`);
	check(list[list.length - 1]?.name === "api (me)", `later project is "api (me)": ${JSON.stringify(list)}`);
	check(added.address?.includes(encodeURIComponent("api (me)")), `address has the encoded name: ${added.address}`);
	const page = await fetch(`${s.url}${added.address}`);
	check(page.status === 200, `page opens: ${page.status}`);
	const again = await fetch(`${s.url}${added.address}`);
	check(again.status === 200 && (await again.text()).includes("werk-token"), "reload opens the same project");
	const shape = await fetch(`${s.url}${added.address}api/shape`);
	check(shape.status === 200, `data of the later project: ${shape.status}`);
	const r1 = await fetch(`${s.url}/p/nothing-here/`);
	const r2 = await fetch(`${s.url}/p/nothing-here/api/shape`);
	check(r1.status >= 400 && r2.status >= 400, `unknown name refused: ${r1.status} ${r2.status}`);
	check((await fetch(`${s.url}/projects`)).status === 200, "project list address answers");
} finally { await s.stop(); }
finish();
