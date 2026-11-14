import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { check, gitRepo, projects, serve, tmp } from "./w-lib.ts";

const base = tmp();
const alpha = gitRepo(join(base, "alpha"));
const gamma = gitRepo(join(base, "gamma"));
// A different live werk server, with its own user folder, holds the project lock of gamma.
const other = await serve(gamma, join(base, "user-other"));
let mine: Awaited<ReturnType<typeof serve>> | undefined;
try {
	const lock = JSON.parse(readFileSync(join(gamma, ".werk/server.lock"), "utf8"));
	const userDir = join(base, "user");
	mkdirSync(userDir, { recursive: true });
	writeFileSync(join(userDir, "projects.json"), JSON.stringify([gamma]));
	mine = await serve(alpha, userDir);
	const list = await projects(mine.url);
	const a = list.find((e) => e.name === "alpha");
	const g = list.find((e) => e.name === "gamma");
	check(a?.status === "open", "alpha is open: " + JSON.stringify(list));
	check(g?.status === "locked", "gamma is locked: " + JSON.stringify(list));
	const r = await fetch(mine.url + g.address);
	const body = await r.text();
	check(r.status >= 400 || !/<body>werk<\/body>/.test(body), `opening gamma must not open it, got ${r.status}: ${body}`);
	check(body.includes(String(lock.pid)) && body.includes(String(other.port)), `the answer names pid ${lock.pid} and port ${other.port}: ${body}`);
} finally {
	mine?.stop();
	other.stop();
}
