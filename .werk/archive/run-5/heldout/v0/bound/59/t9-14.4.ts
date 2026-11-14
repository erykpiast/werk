import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appCopy, serveCopy } from "./t9-d-lib.ts";
import { done, ok, tmp } from "./t9-lib.ts";

const app = appCopy();
const s = await serveCopy(app, { WERK_USER_DIR: tmp() });
const answer = async () => (await (await fetch(`${s.url}/test/answer`)).text()).trim();
const listeners = () => Bun.spawnSync(["lsof", "-nP", `-iTCP:${s.port}`, "-sTCP:LISTEN", "-t"]).stdout.toString().split("\n").filter(Boolean);
try {
	const first = await answer();
	ok(first.startsWith("answer-one:"), `the route answers: ${first}`);
	const pid = first.split(":")[1];
	const before = listeners();
	const file = join(app, "src/server/test-routes.ts");
	writeFileSync(file, readFileSync(file, "utf8").replace('"answer-one:"', '"answer-two:"'));
	// The person waits for the reload.
	let after = first;
	for (let i = 0; i < 100 && after === first; i++) {
		await Bun.sleep(100);
		after = await answer().catch(() => first);
	}
	ok(after.startsWith("answer-two:"), `the answer shows the edit: ${after}`);
	ok(after.split(":")[1] === pid, `same process: ${pid} / ${after}`);
	ok(/reuses the live server/.test(s.output()), `the log says the server reuses the live server:\n${s.output()}`);
	const now = listeners();
	ok(now.length === 1 && now[0] === before[0], `only one server listens, on the same port: ${before} / ${now}`);
} finally {
	await s.stop();
}
done();
