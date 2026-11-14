import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, finish } from "./lib.ts";
import { copyWithTestRoutes, kidsOf, startServer } from "./lib-E14.ts";

const c = copyWithTestRoutes();
const { s } = await startServer(c.entry, { extra: { BUN_OPTIONS: `--preload ${c.dir}/scripts/verbs-plugin.ts` } });
try {
	const a1 = await (await fetch(`${s.url}/test/answer`)).text();
	const kids = kidsOf(s.proc.pid as number);
	const f = join(c.dir, "src/server/test-routes.ts");
	writeFileSync(f, readFileSync(f, "utf8").replace("answer-one:", "answer-two:"));
	const end = Date.now() + 15000;
	let a2 = a1;
	while (Date.now() < end && a2 === a1) { await Bun.sleep(100); try { a2 = await (await fetch(`${s.url}/test/answer`)).text(); } catch {} }
	check(a2.startsWith("answer-two:"), `answer shows the edit: ${a2}`);
	check(a2.split(":")[1] === a1.split(":")[1], `same process: ${a1} -> ${a2}`);
	check(JSON.stringify(kidsOf(s.proc.pid as number)) === JSON.stringify(kids), "server child changed");
	check(new RegExp(`reuses the live server on port ${s.port}`).test(s.output()), `log lacks reuse line: ${s.output()}`);
	check((s.output().match(/serves on/g) ?? []).length === 1, `more than one start: ${s.output()}`);
	const l = Bun.spawnSync(["lsof", "-nP", `-iTCP:${s.port}`, "-sTCP:LISTEN", "-t"]).stdout.toString().trim().split("\n").filter(Boolean);
	check(l.length === 1, `listeners: ${l}`);
} finally { await s.stop(); }
finish();
