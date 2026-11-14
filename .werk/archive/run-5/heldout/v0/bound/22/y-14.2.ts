import { request } from "node:http";
import { check } from "./y-lib.ts";
import { copyWithTestRoutes, serve, tokenOf } from "./y-lib14.ts";
const { app, proj } = copyWithTestRoutes();
const s = await serve(app, proj);
const send = (host: string, token: string) =>
	new Promise<number>((res, rej) => {
		const q = request({ host: "127.0.0.1", port: s.port, path: "/test/change", method: "POST", headers: { host, "x-werk-token": token } }, (r) => { r.resume(); res(r.statusCode ?? 0); });
		q.on("error", rej);
		q.end();
	});
try {
	const token = await tokenOf(s.url);
	const bad = await send("evil.example.com", token);
	check(bad === 403, "foreign Host status " + bad);
	const good = await send("localhost", token);
	check(good === 200, "localhost Host status " + good);
} finally { s.cleanup(); }
