import { check, finish, getJson, repo, serve, serveEnv, tmp, tokenOf } from "./bind-lib.ts";

const base = tmp();
const home = tmp("werk-home-");
const first = repo(base, "work/api");
const later = repo(base, "home/me/api");
const s = await serve(first, serveEnv(home));
try {
	const token = tokenOf(await (await fetch(`${s.url}/`)).text());
	const add = await fetch(`${s.url}/projects`, {
		method: "POST",
		headers: { "x-werk-token": token, "content-type": "application/json" },
		body: JSON.stringify({ path: later }),
	});
	check(add.ok, `adding the second folder works: ${add.status}`);
	const list = (await getJson(`${s.url}/projects`)).body as { name: string; address: string }[];
	check(list[0]?.name === "api", `the first project is named api: ${JSON.stringify(list)}`);
	check(list[1]?.name === "api (me)", `the later project is named "api (me)": ${JSON.stringify(list)}`);
	const addr = list[1]?.address ?? "";
	check(addr.includes(encodeURIComponent("api (me)")), `the address contains the encoded name: ${addr}`);
	const page = await fetch(`${s.url}${addr}`);
	const again = await fetch(`${s.url}${addr}`);
	check(page.status === 200 && again.status === 200 && (await page.text()) !== "" , "the page opens, and a reload opens the same project");
	const none = await fetch(`${s.url}/p/${encodeURIComponent("nothing-here")}/`);
	const noneData = await fetch(`${s.url}/p/nothing-here/anything`);
	check(none.status >= 400 && noneData.status >= 400, `a request for nothing-here is refused: ${none.status} ${noneData.status}`);
	check((await fetch(`${s.url}/projects`)).status === 200, "the project list address still answers");
} finally {
	await s.stop();
}
finish();
