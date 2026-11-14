import { alive, check, childPids, finish, repo, serve, serveEnv, tmp } from "./bb-E-serve.ts";

const parent = tmp("werk-e-serve-");
const dir = repo(parent, "proj");
const home = tmp("werk-home-");
const s = await serve(dir, serveEnv(home));
let s2: Awaited<ReturnType<typeof serve>> | undefined;
try {
	const page = await fetch(s.url);
	check(page.status === 200, `page status ${page.status}`);
	const kids = childPids(s.proc.pid);
	check(kids.length === 1, `expected one child, got ${kids}`);
	process.kill(s.proc.pid as number, "SIGKILL");
	const killed = Date.now();
	while (kids.some(alive) && Date.now() - killed < 3000) await Bun.sleep(25);
	const took = Date.now() - killed;
	check(!kids.some(alive), "the child still runs 3 s after the kill");
	check(took <= 1000, `the child stopped after ${took} ms, want within 1000`);
	let accepts = true;
	try {
		await fetch(s.url, { signal: AbortSignal.timeout(2000) });
	} catch {
		accepts = false;
	}
	check(!accepts, "the port still accepts connections");
	try {
		s2 = await serve(dir, serveEnv(home));
		check((await fetch(s2.url)).status === 200, "second serve does not answer");
	} catch (e) {
		check(false, `serve again on the same project failed: ${e}`);
	}
} finally {
	await s.stop();
	await s2?.stop();
}
finish();
