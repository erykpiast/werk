import { readFileSync } from "node:fs";
import { project } from "./hd-lib.ts";
import { appCopy, check, finish, need, killTree, opener, projectList, repo, startServe, tmp, waitListening } from "./hd-lib-G.ts";

const app = appCopy();
const alpha = project("alpha");
const beta = repo(tmp(), "beta", false); // a git repository with no map
const op = opener(tmp());
const env = { WERK_USER_DIR: alpha.home, WERK_OPEN: op.program };
const s = startServe(app, alpha.dir, env);
let second: ReturnType<typeof startServe> | undefined;
try {
	await waitListening(s);
	second = startServe(app, beta, env);
	const code = await Promise.race([second.wait(), Bun.sleep(30000).then(() => -999)]);
	check(code === 0, `second start exits 0 without staying: code ${code}: ${second.output()}`);
	check(!/serves on/.test(second.output()), "second start started its own server");
	const list = await projectList(s.url);
	check(list.length === 2 && list[0]?.path === alpha.dir && list[1]?.path === beta, `project list: ${JSON.stringify(list)}`);
	check(list.map((e) => e.name).join(",") === "alpha,beta", `names: ${list.map((e) => e.name)}`);
	const b = list.find((e) => e.path === beta);
	need(b, "beta on the list");
	let opened = "";
	try { opened = readFileSync(op.log, "utf8").trim(); } catch {}
	check(opened === `${s.url}${b.address}`, `opened ${JSON.stringify(opened)}, want ${s.url}${b.address}`);
	check(b.address.includes("beta"), "address names beta");
	const idx = await fetch(`${s.url}${b.address}api/index`);
	const text = await idx.text();
	check(idx.status === 200, `index status ${idx.status}: ${text}`);
	let ids: string[] = [];
	try {
		const j = JSON.parse(text);
		const arr = Array.isArray(j) ? j : (j.cards ?? j.nodes ?? []);
		ids = arr.map((c: { id: string }) => c.id);
	} catch {}
	check(ids.includes("what") && ids.includes("how") && ids.length === 2, `cards of beta: ${text}`);
	const page = await fetch(`${s.url}${b.address}`);
	check(page.status === 200, `page of beta: ${page.status}`);
} finally {
	killTree(s.proc);
	killTree(second?.proc);
}
finish();
