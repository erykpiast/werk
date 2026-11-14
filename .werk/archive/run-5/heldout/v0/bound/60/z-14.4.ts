import { readFileSync, writeFileSync } from "node:fs";
import { appCopy, check, project, ROUTES, sleep, startServe } from "./z-lib.ts";

const app = appCopy(ROUTES);
const s = await startServe(app.entry, project());
try {
	check(
		(await (await fetch(s.url + "/test-answer")).text()) === "answer one",
		"first answer wrong",
	);
	const kids = s.childPids();
	writeFileSync(
		app.routesFile,
		readFileSync(app.routesFile, "utf8").replace("answer one", "answer two"),
	);
	let got = "";
	for (let i = 0; i < 100 && got !== "answer two"; i++) {
		await sleep(100);
		got = await (await fetch(s.url + "/test-answer")).text();
	}
	check(
		got === "answer two",
		"answer did not show the edit: " + got + "\n" + s.log(),
	);
	check(
		JSON.stringify(s.childPids()) === JSON.stringify(kids),
		"process changed",
	);
	check(
		s.log().includes(`reuses the live server on port ${s.port}`),
		"no reuse line:\n" + s.log(),
	);
	check(
		(s.log().match(/serves on/g) ?? []).length === 1,
		"more than one server started:\n" + s.log(),
	);
} finally {
	s.cleanup();
}
