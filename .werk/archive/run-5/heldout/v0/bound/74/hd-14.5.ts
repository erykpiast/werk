import { project } from "./hd-lib.ts";
import { alive, appCopy, check, finish, need, killTree, descendants, startServe, until, waitListening, tokenOf } from "./hd-lib-G.ts";

const app = appCopy();
const p = project();
let s = startServe(app, p.dir, { WERK_USER_DIR: p.home });
const all: (typeof s)[] = [s];
try {
	await waitListening(s);
	const page = await fetch(`${s.url}/`);
	check(page.status === 200 && !!tokenOf(await page.text()), "page loads");
	const port = s.port;
	const kids = descendants(s.proc.pid as number);
	need(kids.length >= 1, "the parent has a child");
	process.kill(s.proc.pid as number, "SIGKILL");
	const t0 = Date.now();
	const stopped = await until(() => kids.every((k) => !alive(k)), 1000);
	check(stopped, `child still alive ${Date.now() - t0} ms after the kill`);
	const refused = await until(async () => {
		try {
			await fetch(`http://127.0.0.1:${port}/`);
			return false;
		} catch {
			return true;
		}
	}, 2000);
	check(refused, "the port still accepts connections");
	s = startServe(app, p.dir, { WERK_USER_DIR: p.home });
	all.push(s);
	try {
		await waitListening(s, 20000);
		check((await fetch(`${s.url}/`)).status === 200, "second serve answers");
	} catch (e) {
		check(false, `second serve did not start: ${e}`);
	}
} finally {
	for (const x of all) killTree(x.proc);
	for (const x of all) for (const k of descendants(x.proc.pid as number)) try { process.kill(k, "SIGKILL"); } catch {}
}
finish();
