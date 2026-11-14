import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ok, done, project } from "./lib.ts";
import { alive, copyWithTestRoutes, serve } from "./lib-g6.ts";
const app = copyWithTestRoutes();
const p = project();
const s = await serve(app, p.dir, p.u);
const a1 = await (await fetch(`${s.url}/test/answer`)).text();
const page = join(app, "src/server/page.ts");
writeFileSync(page, readFileSync(page, "utf8").replace("answer-one:", "answer-two:"));
// The step says "waits for the reload": the person waits until the server answers with the edit.
const end = Date.now() + 15000;
let a2 = a1;
while (Date.now() < end && a2 === a1) {
	await Bun.sleep(100);
	try {
		a2 = await (await fetch(`${s.url}/test/answer`)).text();
	} catch {}
}
ok(a2.startsWith("answer-two:"), `answer shows no edit: ${a2}`);
ok(a2.split(":")[1] === a1.split(":")[1], `process changed: ${a1} -> ${a2}`);
ok(/reuses the live server on port/.test(s.out()), `log lacks the reuse line: ${s.out()}`);
ok((s.out().match(/serves on/g) ?? []).length === 1, `more than one start line: ${s.out()}`);
const l = Bun.spawnSync(["lsof", "-nP", `-iTCP:${s.port}`, "-sTCP:LISTEN", "-t"]).stdout.toString().trim().split("\n").filter(Boolean);
ok(l.length === 1 && alive(Number(l[0])), `listeners: ${l}`);
done();
