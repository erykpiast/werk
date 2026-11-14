import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { baseCopy, check, finish, getJson, serve, serveEnv, tmp } from "./bb-F-lib.ts";

const parent = tmp("bbF-");
const gamma = baseCopy("gamma", parent);
const alpha = baseCopy("alpha", parent);
const homeX = tmp("bbF-homeX-");
const homeY = tmp("bbF-homeY-");
// A different live server (own user dir) holds gamma's project lock.
const x = await serve(gamma, serveEnv(homeX));
let y: Awaited<ReturnType<typeof serve>> | undefined;
try {
	const lock = JSON.parse(readFileSync(join(gamma, ".werk", "server.lock"), "utf8")) as { pid: number; port?: number };
	check(lock.port === x.port, `gamma lock names the port of server X: ${JSON.stringify(lock)} vs ${x.port}`);
	// "gamma" is on my project list.
	mkdirSync(homeY, { recursive: true });
	writeFileSync(join(homeY, "projects.json"), `${JSON.stringify([gamma], null, 2)}\n`);
	y = await serve(alpha, serveEnv(homeY));
	const list = await getJson(`${y.url}/projects`);
	const rows = (Array.isArray(list.body) ? list.body : []) as { name: string; status: string }[];
	check(rows.find((r) => r.name === "alpha")?.status === "open", `alpha open: ${JSON.stringify(list.body)}`);
	check(rows.find((r) => r.name === "gamma")?.status === "locked", `gamma locked: ${JSON.stringify(list.body)}`);
	const r = await fetch(`${y.url}/p/gamma/`);
	const text = await r.text();
	check(r.status >= 400, `gamma does not open: status ${r.status}`);
	check(!/<body>werk<\/body>/.test(text), `gamma did not get the page: ${text}`);
	check(text.includes(String(lock.port)), `answer shows the port ${lock.port}: ${text}`);
	check(text.includes(String(lock.pid)), `answer shows the process id ${lock.pid}: ${text}`);
} finally {
	await y?.stop();
	await x.stop();
}
finish();
