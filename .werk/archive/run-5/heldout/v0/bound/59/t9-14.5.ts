import { serve } from "./t9-d-lib.ts";
import { done, ok, project } from "./t9-lib.ts";

const p = project();
const env = { WERK_USER_DIR: p.u };
const s = await serve(p.dir, env);
const kidsSeen: number[] = [];
let again: Awaited<ReturnType<typeof serve>> | undefined;
try {
	const page = await fetch(`${s.url}/`);
	ok(page.status === 200, `the page loads on the server port: ${page.status}`);
	const parent = s.proc.pid as number;
	const kids = Bun.spawnSync(["pgrep", "-P", String(parent)]).stdout.toString().split("\n").filter(Boolean).map(Number);
	kidsSeen.push(...kids);
	ok(kids.length === 1, `the parent has one server child: ${kids}`);
	process.kill(parent, "SIGKILL");
	const t0 = Date.now();
	const alive = (pid: number) => {
		try {
			process.kill(pid, 0);
			return true;
		} catch {
			return false;
		}
	};
	while (Date.now() - t0 < 1000 && kids.some(alive)) await Bun.sleep(25);
	ok(!kids.some(alive), `the server child stopped within one second (${Date.now() - t0} ms)`);
	const conn = await fetch(`${s.url}/`).then(() => true, () => false);
	ok(!conn, "the port no longer accepts connections");
	again = await serve(p.dir, env);
	ok((await fetch(`${again.url}/`)).status === 200, "the person can run werk serve again on the same project");
} finally {
	await again?.stop();
	await s.stop();
	for (const k of kidsSeen)
		try {
			process.kill(k, "SIGKILL");
		} catch {}
}
done();
