import { check } from "./z-lib.ts";
import { checkFolder, ticket } from "./z-lib31.ts";
const r = checkFolder({
	"01-login": ticket(),
	"02-logout": ticket({ blocked_by: "1" }),
});
check(r.code === 0, `exit ${r.code}\n${r.out}`);
check(/^0 failures$/m.test(r.stdout), "count line missing zero failures:\n" + r.out);
check(!/: /.test(r.stdout.replace(/^0 failures$/m, "")), "a failure line is printed:\n" + r.out);
