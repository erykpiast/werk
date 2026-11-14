import { check } from "./y-lib.ts";
import { copyWithTestRoutes, serve } from "./y-lib14.ts";
const { app, proj } = copyWithTestRoutes();
const s = await serve(app, proj);
const alive = (p: number) => { try { process.kill(p, 0); return true; } catch { return false; } };
let s2: Awaited<ReturnType<typeof serve>> | undefined;
try {
	check((await fetch(s.url)).status === 200, "page did not load");
	const [child] = s.childPids();
	check(!!child, "no server child");
	process.kill(s.parent.pid, "SIGKILL");
	const t = Date.now();
	while (alive(child) && Date.now() - t < 3000) await Bun.sleep(20);
	check(!alive(child) && Date.now() - t <= 1000, "child still alive after " + (Date.now() - t) + " ms");
	let refused = false;
	try { await fetch(s.url); } catch { refused = true; }
	check(refused, "port still accepts connections");
	s2 = await serve(app, proj);
	check((await fetch(s2.url)).status === 200, "second serve did not answer");
} finally { s.cleanup(); s2?.cleanup(); }
