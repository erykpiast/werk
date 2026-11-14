// Real changing route POST /projects (no test route exists).
import { connect } from "node:net";
import { check, finish, repo, tmp, serve, serveEnv, tokenOf } from "./lib.ts";

const proj = repo(tmp("werk-e142-"), "proj");
const other = repo(tmp("werk-e142o-"), "other");
const s = await serve(proj, serveEnv(tmp("werk-e142h-")));
// raw request so the Host header can be set
function raw(host: string, token: string, path: string): Promise<string> {
	return new Promise((res, rej) => {
		const sock = connect(s.port, "127.0.0.1");
		let data = "";
		const body = JSON.stringify({ path });
		sock.on("connect", () => sock.write(`POST /projects HTTP/1.1\r\nHost: ${host}\r\nx-werk-token: ${token}\r\ncontent-type: application/json\r\ncontent-length: ${body.length}\r\nconnection: close\r\n\r\n${body}`));
		sock.on("data", (c) => (data += c));
		sock.on("end", () => res(data));
		sock.on("error", rej);
	});
}
try {
	const token = tokenOf(await (await fetch(`${s.url}/`)).text());
	const bad = await raw("evil.example.com", token, other);
	check(/^HTTP\/1.1 4\d\d/.test(bad), `non-loopback Host refused: ${bad.split("\r\n")[0]}`);
	const list = (await (await fetch(`${s.url}/projects`)).json()) as { path: string }[];
	check(!list.some((p) => p.path === other), "project was added despite refusal");
	const good = await raw(`localhost:${s.port}`, token, other);
	check(/^HTTP\/1.1 200/.test(good), `Host localhost succeeds: ${good.split("\r\n")[0]}`);
} finally { await s.stop(); }
finish();
