import { check, checkFolder, ticket, lines, finish } from "./lib-G.ts";
const r = checkFolder({ "01-login": ticket(), "02-logout": ticket({ blocked_by: "1" }) });
check(/^0 failures$/m.test(r.out), "count line zero failures: " + r.all);
check(lines(r.out).length === 1, "no failure line printed: " + r.all);
check(r.code === 0, "exit 0, got " + r.code);
finish();
