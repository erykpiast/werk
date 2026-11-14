import { check, finish, serve, serveEnv, repo, tmp } from "./lib.ts";
import { alive, kidsOf } from "./lib-E14.ts";

const proj = repo(tmp("werk-e145-"), "proj");
const home = tmp("werk-e145h-");
let s2: Awaited<ReturnType<typeof serve>> | undefined;
const s = await serve(proj, serveEnv(home));
try {
	check((await fetch(`${s.url}/`)).status === 200, "page loads");
	const [child] = kidsOf(s.proc.pid as number);
	check(!!child, "server child exists");
	process.kill(s.proc.pid as number, "SIGKILL");
	const t = Date.now();
	while (child && alive(child) && Date.now() - t < 4000) await Bun.sleep(20);
	const took = Date.now() - t;
	check(!!child && !alive(child) && took <= 1000, `child stops within 1 s: ${took} ms`);
	let refused = false;
	try { await fetch(`${s.url}/`); } catch { refused = true; }
	check(refused, "port still accepts connections");
	s2 = await serve(proj, serveEnv(home));
	check((await fetch(`${s2.url}/`)).status === 200, "second serve answers");
} finally { await s.stop(); await s2?.stop(); }
finish();
