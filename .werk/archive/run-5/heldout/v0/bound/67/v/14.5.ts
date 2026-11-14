import { ok, done, project } from "./lib.ts";
import { alive, copyWithTestRoutes, serve } from "./lib-g6.ts";
const app = copyWithTestRoutes();
const p = project();
const s = await serve(app, p.dir, p.u);
ok((await fetch(s.url)).status === 200, "page did not load");
const [child] = s.childPids();
if (!child) {
	ok(false, "no server child");
	done();
}
process.kill(s.parent.pid, "SIGKILL");
const t = Date.now();
while (alive(child as number) && Date.now() - t < 3000) await Bun.sleep(20);
const took = Date.now() - t;
ok(!alive(child as number) && took <= 1000, `child alive or slow: ${took} ms`);
let refused = false;
try {
	await fetch(s.url);
} catch {
	refused = true;
}
ok(refused, "port still accepts connections");
const s2 = await serve(app, p.dir, p.u);
ok((await fetch(s2.url)).status === 200, "second serve does not answer");
done();
