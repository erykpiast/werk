import { check, finish, projectCount, start, tokenFrom } from "./bb-E-serve.ts";

const { s, other } = await start();
try {
	const token = await tokenFrom(s);
	const url = `http://127.0.0.1:${s.port}/projects`;
	const body = JSON.stringify({ path: other });
	const headers = (host: string) => ({ "x-werk-token": token, host, "content-type": "application/json" });
	const n0 = await projectCount(s);
	let r = await fetch(url, { method: "POST", headers: headers("evil.example.com"), body });
	check(r.status === 403, `Host evil.example.com with the token: status ${r.status}, want a refusal`);
	r = await fetch(`http://127.0.0.1:${s.port}/`, { headers: { host: "evil.example.com" } });
	check(r.status === 403, `a read with a foreign Host: status ${r.status}, want a refusal`);
	check((await projectCount(s)) === n0, "state changed after the refused request");
	r = await fetch(url, { method: "POST", headers: headers("localhost"), body });
	check(r.status === 200, `Host localhost with the token: status ${r.status}: ${await r.text()}`);
	check(!s.output().includes(token), "the log shows the token");
} finally {
	await s.stop();
}
finish();
