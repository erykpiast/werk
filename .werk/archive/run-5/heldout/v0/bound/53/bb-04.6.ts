import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { addVerb, baseProject, check, cleanup, copyOfCheckout, finish, logOf, run } from "./bb-B-lib.ts";
const co = copyOfCheckout(null);
const proj = baseProject();
// werk runs under a different file name
copyFileSync(join(co, "src/cli/werk.ts"), join(co, "src/cli/other-name.ts"));
const entry = "src/cli/other-name.ts";
// "accept": a person-only verb; without the person the CLI refuses before it runs
addVerb(co, "accept.ts", `registerVerb({ name: "accept", summary: "Accept (person only)", personOnly: true, positionals: [{ name: "id", kind: "id" }],
	run(call) { console.log("accepted " + call.positionals[0]); return 0; } });`);
const before = logOf(proj);
let r = run(co, proj, ["accept", "abc"], entry);
check(r.code === 1, `no actor exits 1: ${r.code} ${r.all}`);
check(/only the person/i.test(r.all), `says only the person: ${r.all}`);
check(/(^|[\s:])werk accept\b/.test(r.all) && !r.all.includes("other-name"), `next step starts with werk: ${r.all}`);
check(logOf(proj) === before, "map changed");
r = run(co, proj, ["accept", "abc", "--actor", "you"], entry);
check(r.code === 0 || r.code === 1 && !/only the person/i.test(r.all), `person named: ${r.code} ${r.all}`);
const step_exit0 = r.code === 0;
check(step_exit0, `step says exit 0 for the person: got ${r.code} ${r.all}`);
r = run(co, proj, ["--bogus"], entry);
check(/Usage: werk\b/.test(r.all) && !r.all.includes("other-name"), `usage starts with werk: ${r.code} ${r.all}`);
r = run(co, proj, ["accept", "--bogus"], entry);
check(/Usage: werk accept/.test(r.all), `accept usage: ${r.all}`);
cleanup(co, proj + "/..");
finish();
