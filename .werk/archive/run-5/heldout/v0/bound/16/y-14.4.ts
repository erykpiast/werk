import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check } from "./y-lib.ts";
import { copyWithTestRoutes, serve } from "./y-lib14.ts";
const { app, proj } = copyWithTestRoutes();
const s = await serve(app, proj);
try {
	const a1 = await (await fetch(s.url + "/test/answer")).text();
	const page = join(app, "src/server/page.ts");
	writeFileSync(page, readFileSync(page, "utf8").replace("answer-one:", "answer-two:"));
	const end = Date.now() + 10000;
	let a2 = a1;
	while (Date.now() < end && a2 === a1) { await Bun.sleep(100); try { a2 = await (await fetch(s.url + "/test/answer")).text(); } catch {} }
	check(a2.startsWith("answer-two:"), "answer did not show the edit: " + a2);
	check(a2.split(":")[1] === a1.split(":")[1], "process changed: " + a1 + " -> " + a2);
	check(/reuses the live server on port/.test(s.out()), "log lacks reuse line: " + s.out());
	check((s.out().match(/serves on/g) ?? []).length === 1, "more than one server started: " + s.out());
	const listeners = Bun.spawnSync(["lsof", "-nP", "-iTCP:" + s.port, "-sTCP:LISTEN", "-t"]).stdout.toString().trim().split("\n").filter(Boolean);
	check(listeners.length === 1, "listeners: " + listeners);
} finally { s.cleanup(); }
