import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, listFile, projects, repo, serve, tmp } from "./w-lib15.ts";
const userDir = tmp();
const env = { WERK_USER_DIR: userDir, WERK_OPEN: "true" };
const alpha = repo("alpha");
const gamma = repo("gamma");
// A different live process holds the project lock of gamma.
const other = Bun.spawn(["sleep", "300"]);
process.on("exit", () => other.kill());
try {
	mkdirSync(join(gamma, ".werk"), { recursive: true });
	writeFileSync(join(gamma, ".werk/server.lock"), JSON.stringify({ pid: other.pid, port: 45999 }));
	writeFileSync(listFile(userDir), JSON.stringify([gamma]));
	const s = await serve(alpha, env);
	try {
		const list = await projects(s);
		const a = list.find((e) => e.name === "alpha");
		const g = list.find((e) => e.name === "gamma");
		check(a?.status === "open", "alpha open: " + JSON.stringify(list));
		check(g?.status === "locked", "gamma locked: " + JSON.stringify(list));
		const r = await fetch(s.url + g!.address);
		const body = await r.text();
		check(r.status >= 400 || !/<meta name="werk-token"/.test(body), "gamma does not open: " + r.status + body);
		const seen = body + JSON.stringify(list);
		check(seen.includes(String(other.pid)) && seen.includes("45999"), "pid and port of the holder shown: " + seen);
		check(r.status >= 400 ? body.includes(String(other.pid)) && body.includes("45999") : true, "the refusal names the holder: " + r.status + body);
	} finally {
		s.stop();
	}
} finally {
	other.kill();
}
