import { check, checkFolder, finish, ticket } from "./bb-G-lib.ts";
const r = checkFolder({ "01-login": ticket(), "02-logout": ticket({ blocked_by: "1", stories: "2" }) });
const out = r.out;
check(/^0 failures$/m.test(out), `count line reports zero failures: ${out}${r.err}`);
check(out.trim().split("\n").length === 1, `no failure line is printed: ${out}`);
check(r.code === 0, `exit code 0, got ${r.code}`);
finish();
