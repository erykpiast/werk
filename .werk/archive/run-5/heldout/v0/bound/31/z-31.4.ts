import { check } from "./z-lib.ts";
import { checkFolder, ticket } from "./z-lib31.ts";
const r = checkFolder({
	"01-login": ticket({ blocked_by: "2" }),
	"02-logout": ticket({ blocked_by: "1" }),
	"03-profile": ticket(),
});
const lines = r.stdout.split("\n").filter((l) => l.includes("blocked_by"));
check(lines.length === 1, "expected one blocked_by line:\n" + r.out);
check(lines[0].includes("01-login") && lines[0].includes("02-logout"), "line misses a ticket: " + lines[0]);
check(!r.stdout.includes("03-profile"), "03-profile is named:\n" + r.out);
check(/^1 failure$/m.test(r.stdout), "count line wrong:\n" + r.out);
check(r.code === 1, `exit ${r.code}`);
