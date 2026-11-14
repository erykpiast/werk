import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { check, cli, log, project, verb, werk } from "./lib04.ts";
const d = cli();
copyFileSync(join(d, "src/cli/werk.ts"), join(d, "src/cli/other-name.ts"));
verb(d, "accept.ts", `registerVerb({
	name: "accept", summary: "Accept", personOnly: true, positionals: [{ name: "id", kind: "id" }],
	run(call) { writeFileSync(call.map, readFileSync(call.map, "utf8") + '{"accepted":"' + call.positionals[0] + '"}\\n'); return 0; },
});`);
const p = project('{"id":"abc"}\n');
const before = log(p);
const entry = "src/cli/other-name.ts";
const r = werk(d, p, ["accept", "abc"], entry);
check(r.code === 1, "exit 1: " + r.code + r.out);
check(/only the person/i.test(r.out), "says person only: " + r.out);
check(/(^|\s)werk accept/.test(r.out), "next step starts with werk: " + r.out);
check(!r.out.includes("other-name"), "file name leaked: " + r.out);
check(log(p) === before, "refused call changed the map");
const ok = werk(d, p, ["accept", "abc", "--actor", "you"], entry);
check(ok.code === 0, "person exits 0: " + ok.code + ok.out);
for (const args of [["--bogus"], ["accept", "--bogus"]]) {
	const u = werk(d, p, args, entry);
	check(/Usage: werk\b/.test(u.out) && !u.out.includes("other-name"), "usage starts with werk: " + u.out);
}
