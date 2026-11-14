import { check, checkFolder, finish, ticket } from "./bb-G-lib.ts";
const r = checkFolder({
	"01-login": ticket({ blocked_by: "2" }),
	"02-logout": ticket({ blocked_by: "1" }),
	"03-profile": ticket(),
});
const fails = r.out.trim().split("\n").filter((l) => !/^\d+ failures?$/.test(l));
check(fails.length === 1 && fails[0]!.includes("blocked_by"), `one failure line with blocked_by: ${r.out}`);
check(fails[0]?.includes("01-login") && fails[0]?.includes("02-logout"), `line names both tickets: ${r.out}`);
check(!fails.some((l) => l.includes("03-profile")), "no failure line names 03-profile");
check(/^1 failure$/m.test(r.out), `count line one failure: ${r.out}`);
check(r.code === 1, `exit 1, got ${r.code}`);
finish();
