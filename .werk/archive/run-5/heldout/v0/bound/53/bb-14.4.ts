import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, checkoutCopy, childPids, finish, serve, serveEnv, tmp } from "./bb-E-serve.ts";

const copy = checkoutCopy();
const home = tmp("werk-home-");
const s = await serve(copy.dir, { ...serveEnv(home), BUN_OPTIONS: `--preload ${join(copy.dir, "scripts", "verbs-plugin.ts")}` }, { entryFile: copy.entry });
try {
	// The test route is the page route (GET /): the one route with a handler in the source that returns a fixed answer.
	const first = await (await fetch(s.url)).text();
	check(first.includes("<body>werk</body>"), `unexpected first answer: ${first}`);
	const kids = childPids(s.proc.pid);
	const parentPid = s.proc.pid;
	const page = join(copy.dir, "src", "server", "page.ts");
	writeFileSync(page, readFileSync(page, "utf8").replace("<body>werk</body>", "<body>werk edited</body>"));
	let answer = "";
	const end = Date.now() + 10000;
	while (Date.now() < end) {
		try {
			answer = await (await fetch(s.url)).text();
		} catch {}
		if (answer.includes("werk edited")) break;
		await Bun.sleep(100);
	}
	check(answer.includes("werk edited"), "the answer does not show the edit after the reload");
	check(s.proc.pid === parentPid && JSON.stringify(childPids(s.proc.pid)) === JSON.stringify(kids), "the process changed");
	const again = await fetch(s.url);
	check(again.status === 200, "the same port does not answer");
	check(s.output().includes(`reuses the live server on port ${s.port}`), `no "reuses the live server" line:\n${s.output()}`);
	check((s.output().match(/serves on/g) ?? []).length === 1, `more than one server started:\n${s.output()}`);
	const listeners = Bun.spawnSync(["lsof", "-nP", `-iTCP:${s.port}`, "-sTCP:LISTEN", "-t"]).stdout.toString().split("\n").filter(Boolean);
	check(new Set(listeners).size === 1, `listeners on the port: ${listeners}`);
} finally {
	await s.stop();
}
finish();
