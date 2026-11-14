import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, finish, getJson, repo, serve, serveEnv, tmp } from "./bind-lib.ts";

const base = tmp();
const home = tmp("werk-home-");
const alpha = repo(base, "alpha");
const gamma = repo(base, "gamma");
// Another live server holds gamma: its lock names a live process and a port.
const holder = Bun.spawn(["sleep", "600"]);
mkdirSync(join(gamma, ".werk"), { recursive: true });
writeFileSync(join(gamma, ".werk", "server.lock"), JSON.stringify({ pid: holder.pid, port: 45678 }));
writeFileSync(join(home, "projects.json"), `${JSON.stringify([gamma], null, 2)}\n`);
const s = await serve(alpha, serveEnv(home));
try {
	const list = (await getJson(`${s.url}/projects`)).body as { name: string; status: string; holder?: { pid: number; port: number } }[];
	const a = list.find((e) => e.name === "alpha");
	const g = list.find((e) => e.name === "gamma");
	check(a?.status === "open", `alpha is open: ${JSON.stringify(list)}`);
	check(g?.status === "locked", `gamma is locked: ${JSON.stringify(list)}`);
	const r = await fetch(`${s.url}/p/gamma/`);
	const body = await r.text();
	check(r.status >= 400, `opening gamma does not open it (status ${r.status})`);
	check(body.includes(String(holder.pid)) && body.includes("45678"), `the answer shows the pid ${holder.pid} and port 45678 of the holder: ${body.slice(0, 200)}`);
} finally {
	await s.stop();
	holder.kill();
}
finish();
