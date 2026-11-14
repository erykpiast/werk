import { appCopy, check, project, ROUTES, startServe } from "./z-lib.ts";

const app = appCopy(ROUTES);
const s = await startServe(app.entry, project());
try {
	const before = await (await fetch(s.url + "/test-count")).text();
	const r1 = await fetch(s.url + "/test-change", { method: "POST" });
	check(
		r1.status >= 400 && r1.status < 500,
		`no token should be refused, got ${r1.status}`,
	);
	check(
		(await (await fetch(s.url + "/test-count")).text()) === before,
		"state changed without a token",
	);
	const token = await s.token();
	const r2 = await fetch(s.url + "/test-change", {
		method: "POST",
		headers: { "x-werk-token": token },
	});
	check(r2.status === 200, `with token expected 200, got ${r2.status}`);
	check(
		(await (await fetch(s.url + "/test-count")).text()) !== before,
		"state did not change with token",
	);
	check(!s.log().includes(token), "server log contains the token:\n" + s.log());
} finally {
	s.cleanup();
}
