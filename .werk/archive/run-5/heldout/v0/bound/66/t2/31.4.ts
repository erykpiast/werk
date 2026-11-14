import { check, checkFolder, ticket, failureLines, finish } from "./lib-G.ts";
const r = checkFolder({ "01-login": ticket({ blocked_by: "2" }), "02-logout": ticket({ blocked_by: "1" }), "03-profile": ticket() });
const f = failureLines(r.out);
check(f.length === 1 && /blocked_by/.test(f[0] ?? ""), "one blocked_by line: " + r.all);
check(/01-login/.test(f[0] ?? "") && /02-logout/.test(f[0] ?? ""), "names both: " + f[0]);
check(!/03-profile/.test(r.all), "03-profile named: " + r.all);
check(/^1 failure$/m.test(r.out), "count line 1 failure: " + r.all);
check(r.code === 1, "exit 1, got " + r.code);
finish();
