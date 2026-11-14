import { project } from "./hd-lib.ts";
import { appCopy, check, finish, need, killTree, readFileSync, startServe, until, waitListening, writeFileSync } from "./hd-lib-G.ts";
import { join } from "node:path";

const app = appCopy();
const p = project();
const s = startServe(app, p.dir, { WERK_USER_DIR: p.home });
const listeners = (port: number) => Bun.spawnSync(["lsof", "-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"]).stdout.toString().trim().split("\n").filter(Boolean);
try {
	await waitListening(s);
	const url = s.url;
	const first = await (await fetch(`${url}/`)).text();
	need(first.includes("<body>werk</body>"), `first answer: ${first}`);
	const port = s.port;
	const before = listeners(port);
	need(before.length === 1, `one listener before: ${before}`);
	const page = join(app.dir, "src/server/page.ts");
	writeFileSync(page, readFileSync(page, "utf8").replace("<body>werk</body>", "<body>werk edited</body>"));
	const seen = await until(async () => (await (await fetch(`${url}/`)).text()).includes("werk edited"), 15000);
	check(seen, "the answer shows the edit");
	const after = listeners(port);
	check(after.length === 1 && after[0] === before[0], `same process listens: ${before} -> ${after}`);
	check(s.url === url && s.port === port, "same port");
	check(s.output().includes(`reuses the live server on port ${port}`), `log line missing: ${s.output()}`);
	check(s.output().match(/serves on/g)?.length === 1, "more than one start line");
	check(after.length === 1, "only one server listens");
} finally {
	killTree(s.proc);
}
finish();
