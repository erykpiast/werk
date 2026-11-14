import { appCopy, check, project, ROUTES, startServe } from "./z-lib.ts";

const app = appCopy(ROUTES);
const s = await startServe(app.entry, project());
try {
	const token = await s.token();
	const kids = s.childPids();
	const h = { "x-werk-token": token };
	const r1 = await fetch(s.url + "/test-throw", { method: "POST", headers: h });
	check(r1.status === 500, `throwing route expected 500, got ${r1.status}`);
	const r2 = await fetch(s.url + "/test-change", {
		method: "POST",
		headers: h,
	});
	check(r2.status === 200, `next request expected 200, got ${r2.status}`);
	check(
		kids.length === 1 && JSON.stringify(s.childPids()) === JSON.stringify(kids),
		`server process changed: ${kids} -> ${s.childPids()}`,
	);
	check(
		(s.log().match(/serves on/g) ?? []).length === 1,
		"server started again:\n" + s.log(),
	);
} finally {
	s.cleanup();
}
