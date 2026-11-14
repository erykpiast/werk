import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { check, cli, finish, project, run } from "./lib-B.ts";

const d = cli();
// The command line runs under another file name than werk.
copyFileSync(join(d, "src/cli/werk.ts"), join(d, "src/cli/tool-x.ts"));
const p = project();
const add = p.werk("add", "g1", "--title", "A ghost");
check(add.code === 0, `add: ${add.err}`);
const before = p.map();
let r = run(d, p.dir, ["accept", "g1"], p.home, "tool-x.ts");
check(r.code === 1, `accept with no actor exits 1, got ${r.code}: ${r.all}`);
check(/only the person may run/.test(r.all), `says only the person may run it: ${r.all}`);
check(/werk accept/.test(r.all) && !/tool-x/.test(r.all), `next-step command starts with werk, not the file name: ${r.all}`);
check(p.map() === before, "map unchanged");
r = run(d, p.dir, ["accept", "g1", "--actor", "you"], p.home, "tool-x.ts");
check(r.code === 0, `accept with --actor you exits 0, got ${r.code}: ${r.all}`);
for (const args of [["--bogus"], ["accept", "g1", "--bogus"]]) {
	r = run(d, p.dir, args, p.home, "tool-x.ts");
	check(/Usage: werk\b/.test(r.all), `usage line for ${args.join(" ")} starts with werk: ${r.all}`);
	check(!/tool-x/.test(r.all), `no file name in output for ${args.join(" ")}: ${r.all}`);
}
finish();
