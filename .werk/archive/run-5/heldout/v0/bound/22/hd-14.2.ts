import { project } from "./hd-lib.ts";
import { appCopy, check, finish, need, killTree, post, rawRequest, startServe, tokenOf, waitListening } from "./hd-lib-G.ts";

const app = appCopy();
const p = project();
const s = startServe(app, p.dir, { WERK_USER_DIR: p.home });
try {
	await waitListening(s);
	const token = tokenOf(await (await fetch(`${s.url}/`)).text()) as string;
	need(token, "token");
	const body = JSON.stringify({ path: p.dir });
	const h = (host: string) => ({ host, "x-werk-token": token, "content-type": "application/json" });
	for (const host of ["evil.example.com", "evil.example.com:80", "192.168.1.5"]) {
		const r = await rawRequest(s.port, "POST", "/projects", h(host), body);
		check(r.status === 403, `Host ${host}: expected refusal, got ${r.status}`);
	}
	const ok = await rawRequest(s.port, "POST", "/projects", h("localhost"), body);
	check(ok.status === 200, `Host localhost: expected success, got ${ok.status} ${ok.text}`);
	const ok2 = await rawRequest(s.port, "POST", "/projects", h(`localhost:${s.port}`), body);
	check(ok2.status === 200, `Host localhost:port: expected success, got ${ok2.status}`);
	void post;
} finally {
	killTree(s.proc);
}
finish();
