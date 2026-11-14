import { change, check, childPids, finish, start, tokenFrom } from "./bb-E-serve.ts";

const { s, other } = await start();
try {
	const token = await tokenFrom(s);
	const kids = childPids(s.proc.pid);
	const headers = { "x-werk-token": token };
	// No test route that throws exists in this checkout (handler.ts routes: GET /, GET/POST /projects, GET /p/...). The step names one: /test-throw.
	const r = await fetch(`${s.url}/test-throw`, { method: "POST", headers });
	check(r.status === 500, `a route that throws: status ${r.status}, want a server error (500); no throwing test route exists in the server`);
	const next = await change(s, other, headers);
	check(next.status === 200, `the next valid changing request: status ${next.status}`);
	check(JSON.stringify(childPids(s.proc.pid)) === JSON.stringify(kids), "the server process changed");
	check((s.output().match(/serves on/g) ?? []).length === 1, `the server started again:\n${s.output()}`);
	check(s.proc.exitCode === null, "the parent exited");
} finally {
	await s.stop();
}
finish();
