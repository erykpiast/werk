import { check } from "./y-lib.ts";
import { copyWithTestRoutes, serve, tokenOf } from "./y-lib14.ts";
const { app, proj } = copyWithTestRoutes();
const s = await serve(app, proj);
try {
	const token = await tokenOf(s.url);
	const h = { "x-werk-token": token };
	const before = (await (await fetch(s.url + "/test/answer")).text());
	const r = await fetch(s.url + "/test/throw", { method: "POST", headers: h });
	check(r.status === 500, "throwing route status " + r.status);
	const ok = await fetch(s.url + "/test/change", { method: "POST", headers: h });
	check(ok.status === 200, "next request status " + ok.status);
	check((await (await fetch(s.url + "/test/answer")).text()) === before, "process changed");
	check(s.parent.exitCode === null, "parent exited");
} finally { s.cleanup(); }
