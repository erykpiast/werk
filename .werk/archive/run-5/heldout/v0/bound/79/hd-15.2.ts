import { join } from "node:path";
import { project } from "./hd-lib.ts";
import { appCopy, check, descendants, finish, need, killTree, projectList, startServe, tmp, waitListening, writeFileSync } from "./hd-lib-G.ts";
import { type PEntry } from "./hd-lib-G.ts";

const app = appCopy();
const alpha = project("alpha");
const gamma = project("gamma");
const otherHome = tmp("hd-home-other-");
const mine = alpha.home;
// my project list holds gamma
writeFileSync(join(mine, "projects.json"), JSON.stringify([gamma.dir]));
// a different live server (own user folder, so own machine lock) holds gamma
const holder = startServe(app, gamma.dir, { WERK_USER_DIR: otherHome });
let s: ReturnType<typeof startServe> | undefined;
try {
	await waitListening(holder);
	const pids = [holder.proc.pid as number, ...descendants(holder.proc.pid as number)];
	s = startServe(app, alpha.dir, { WERK_USER_DIR: mine });
	await waitListening(s, 30000);
	const list = await projectList(s.url);
	const a = list.find((e) => e.path === alpha.dir) as PEntry | undefined;
	const g = list.find((e) => e.path === gamma.dir) as PEntry | undefined;
	check(a?.status === "open", `alpha open: ${JSON.stringify(list)}`);
	check(g?.status === "locked", `gamma locked: ${JSON.stringify(list)}`);
	need(g, "gamma listed");
	const r = await fetch(`${s.url}${g.address}`);
	const text = await r.text();
	check(r.status >= 400, `gamma must not open, got ${r.status}`);
	check(!text.includes("<body>"), "gamma served a page");
	check(text.includes(String(holder.port)), `port ${holder.port} not in the answer: ${text}`);
	const pid = pids.find((p) => new RegExp(`process ${p}\\b`).test(text) || text.includes(`"pid":${p}`));
	check(pid !== undefined, `pid of the holder (${pids}) not in the answer: ${text}`);
	check(g.holder?.port === holder.port && pids.includes(g.holder?.pid as number), `list holder: ${JSON.stringify(g.holder)}`);
} finally {
	killTree(s?.proc);
	killTree(holder.proc);
}
finish();
