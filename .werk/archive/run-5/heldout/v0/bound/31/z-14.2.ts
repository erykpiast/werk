import {
	appCopy,
	check,
	project,
	ROUTES,
	rawRequest,
	startServe,
} from "./z-lib.ts";

const app = appCopy(ROUTES);
const s = await startServe(app.entry, project());
try {
	const token = await s.token();
	const bad = await rawRequest(s.port, "POST", "/test-change", {
		Host: "evil.example.com",
		"x-werk-token": token,
	});
	check(/^HTTP\/1\.1 4\d\d/.test(bad), "foreign Host not refused: " + bad);
	const good = await rawRequest(s.port, "POST", "/test-change", {
		Host: "localhost",
		"x-werk-token": token,
	});
	check(/^HTTP\/1\.1 200/.test(good), "Host localhost not accepted: " + good);
} finally {
	s.cleanup();
}
