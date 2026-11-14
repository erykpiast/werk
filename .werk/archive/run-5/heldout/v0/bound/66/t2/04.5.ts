import { existsSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { check, cli, finish, project, run, verb } from "./lib-B.ts";

const p = project({ init: false });
let up = p.dir;
for (;;) {
	check(!existsSync(join(up, ".werk")), `no map in ${up}`);
	if (dirname(up) === up) break;
	up = dirname(up);
}
const d = cli();
const ran = join(p.dir, "ran.txt");
verb(d, "probe.ts", `registerVerb({ name: "probe", summary: "p", run: () => { appendFileSync(${JSON.stringify(ran)}, "x"); return 0; } });`);
for (const args of [["probe"], ["show"], ["add", "x", "--title", "t"]]) {
	const r = args[0] === "probe" ? run(d, p.dir, args, p.home) : p.werk(...args);
	check(r.code !== 0, `werk ${args[0]} fails, exit ${r.code}`);
	check(/no map/i.test(r.err), `werk ${args[0]} says no map was found: ${r.err}`);
	check(r.out === "", `werk ${args[0]} prints nothing on stdout: ${r.out}`);
}
check(!existsSync(ran), "the probe verb did not run");
check(!readdirSync(p.dir).includes(".werk"), "no map was created by the add");
finish();
