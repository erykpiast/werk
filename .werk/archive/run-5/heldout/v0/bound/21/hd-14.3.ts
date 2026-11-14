import { project } from "./hd-lib.ts";
import { alive, appCopy, check, finish, need, killTree, post, readFileSync, repo, startServe, tmp, tokenOf, waitListening, writeFileSync } from "./hd-lib-G.ts";
import { join } from "node:path";

const app = appCopy();
// The product has no throwing route: the copy gets one, as the product's own tests do with a copy.
const pr = join(app.dir, "src/server/project-routes.ts");
writeFileSync(
	pr,
	readFileSync(pr, "utf8").replace(
		"return [\n\t\t{\n\t\t\tmethod: \"GET\",\n\t\t\tpath: PROJECTS_PATH,",
		'return [\n\t\t{ method: "GET", path: "/boom", handle: () => { throw new Error("boom"); } },\n\t\t{\n\t\t\tmethod: "GET",\n\t\t\tpath: PROJECTS_PATH,',
	),
);
need(readFileSync(pr, "utf8").includes("/boom"), "could not add the throwing route to the copy");
const p = project();
const other = repo(tmp(), "other");
const s = startServe(app, p.dir, { WERK_USER_DIR: p.home });
try {
	await waitListening(s);
	const pid = s.proc.pid as number;
	const port = s.port;
	const token = tokenOf(await (await fetch(`${s.url}/`)).text()) as string;
	const r = await fetch(`${s.url}/boom`);
	check(r.status === 500, `throwing route: expected 500, got ${r.status}`);
	const r2 = await post(s.url, "/projects", token, { path: other });
	check(r2.status === 200, `next changing request: got ${r2.status}`);
	check(s.proc.exitCode === null && alive(pid), "parent still running");
	check(s.output().match(/serves on/g)?.length === 1, `one start only: ${s.output()}`);
	const kids = Bun.spawnSync(["pgrep", "-P", String(pid)]).stdout.toString().trim().split("\n").filter(Boolean);
	check(kids.length === 1, "one server child");
	const m = Bun.spawnSync(["lsof", "-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"]).stdout.toString().trim().split("\n").filter(Boolean);
	check(m.length === 1 && kids.includes(m[0] as string), `same child listens on same port: ${m} vs ${kids}`);
} finally {
	killTree(s.proc);
}
finish();
