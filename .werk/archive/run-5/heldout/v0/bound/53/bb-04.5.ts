import { mkdtempSync, realpathSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addVerb, check, cleanup, copyOfCheckout, finish, run } from "./bb-B-lib.ts";
const co = copyOfCheckout(null);
const empty = realpathSync(mkdtempSync(join(tmpdir(), "bb-nomap-")));
addVerb(co, "probe.ts", `registerVerb({ name: "probe", summary: "x", run() { console.log("VERB RAN"); return 0; } });`);
for (const verb of ["probe", "show"]) {
	const r = run(co, empty, [verb]);
	check(r.code !== 0, `${verb} exits non-zero: ${r.code}`);
	check(/no map/i.test(r.all), `${verb} says no map: ${r.all}`);
	check(!r.all.includes("VERB RAN"), `${verb} did not run`);
}
check(readdirSync(empty).filter((f) => !f.startsWith(".nohome")).length === 0, "folder untouched");
cleanup(co, empty);
finish();
