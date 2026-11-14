import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { addProject, check, listFile, projects, repo, root, serve, tmp } from "./w-lib15.ts";
// Dev mode runs from werk's own checkout. This test uses a scratch copy of it so the real checkout is never written.
import { cpSync, symlinkSync } from "node:fs";
const app = tmp();
for (const n of ["src", "scripts", "package.json", "bunfig.toml", "tsconfig.json", ".bun-version", "client"]) {
	try { cpSync(join(root, n), join(app, n), { recursive: true }); } catch {}
}
symlinkSync(join(root, "node_modules"), join(app, "node_modules"));
Bun.spawnSync(["git", "init", "-q", "-b", "main"], { cwd: app });
const userDir = tmp();
const alpha = repo("alpha");
writeFileSync(listFile(userDir), JSON.stringify([alpha], null, 2) + "\n");
const stored = readFileSync(listFile(userDir), "utf8");
const env = { WERK_USER_DIR: userDir, WERK_OPEN: "true" };
const appName = app.split("/").at(-1)!;
const s = await serve(app, { ...env, WERK_DEV: "1" }, [], app);
try {
	let list = await projects(s);
	check(list[0]?.name === appName && list[0].dev === true, "checkout first with its plain folder name: " + JSON.stringify(list));
	check(list[1]?.name === "alpha", "alpha second: " + JSON.stringify(list));
	check(readFileSync(listFile(userDir), "utf8") === stored, "stored list changed: " + readFileSync(listFile(userDir), "utf8"));
	// The removal: there is no remove route in the server, so try the plain ones a user could.
	const token = (await (await fetch(s.url + "/")).text()).match(/content="([^"]+)"/)![1]!;
	const h = { "x-werk-token": token, "content-type": "application/json" };
	const tries = [
		fetch(s.url + "/projects", { method: "DELETE", headers: h, body: JSON.stringify({ path: app, name: appName }) }),
		fetch(s.url + "/p/" + encodeURIComponent(appName) + "/", { method: "DELETE", headers: h }),
	];
	const rs = await Promise.all(tries);
	check(
		rs.some((r) => r.status >= 400 && (r.headers.get("content-type") ?? "").includes("json")),
		"no removal operation answers with a refusal (only the router's plain not found): " + rs.map((r) => r.status),
	);
	list = await projects(s);
	check(list[0]?.name === appName, "checkout still first");
} finally {
	s.stop();
}
const s2 = await serve(app, env, [], app);
try {
	const list = await projects(s2);
	check(!list.some((e) => e.dev || e.path === app), "checkout on the list outside dev mode: " + JSON.stringify(list));
} finally {
	s2.stop();
}
