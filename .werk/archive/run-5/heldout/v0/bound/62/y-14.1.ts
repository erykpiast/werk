import { check } from "./y-lib.ts";
import { copyWithTestRoutes, serve, tokenOf } from "./y-lib14.ts";
const { app, proj } = copyWithTestRoutes();
const s = await serve(app, proj);
try {
	const r1 = await fetch(s.url + "/test/change", { method: "POST" });
	check(r1.status === 403, "no-token POST status " + r1.status);
	check((await (await fetch(s.url + "/test/state")).text()) === "0", "state changed without token");
	const token = await tokenOf(s.url);
	const r2 = await fetch(s.url + "/test/change", { method: "POST", headers: { "x-werk-token": token } });
	check(r2.status === 200, "token POST status " + r2.status);
	check(!s.out().includes(token), "token in server log");
} finally { s.cleanup(); }
