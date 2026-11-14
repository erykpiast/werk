import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { copyOfCheckout, logOf, project, run } from "./hd-lib-C.ts";
import { check, finish, need } from "./hd-lib.ts";
const co = copyOfCheckout();
copyFileSync(join(co, "src/cli/werk.ts"), join(co, "src/cli/other-name.ts"));
const entry = "src/cli/other-name.ts";
const p = project(co);
need(run(co, p, ["add", "abc", "--title", "T abc"], entry).code === 0, "add abc");
const before = logOf(p);
const r = run(co, p, ["accept", "abc"], entry);
check(r.code === 1, "exit 1: " + r.code + r.all);
check(/only the person may run/i.test(r.all), "says only the person may run it: " + r.all);
check(/(^|[\s:])werk accept/.test(r.all) && !r.all.includes("other-name"), "next step starts with werk: " + r.all);
check(logOf(p) === before, "refused call changed the map");
const ok = run(co, p, ["accept", "abc", "--actor", "you"], entry);
check(ok.code === 0, "with actor you exits 0: " + ok.code + ok.all);
for (const args of [["--bogus"], ["accept", "--bogus"]]) {
	const u = run(co, p, args, entry);
	check(/Usage: werk\b/.test(u.all) && !u.all.includes("other-name"), `usage starts with werk for ${args}: ` + u.all);
}
finish();
