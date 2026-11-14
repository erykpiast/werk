import { check } from "./z-lib.ts";
import { checkFolder, ticket } from "./z-lib31.ts";
const r = checkFolder({
	"01-login": ticket(),
	"02-logout": ticket({ build: "A person signs out.\n\nEdit src/auth/logout.ts to do it." }),
});
const lines = r.stdout.split("\n").filter((l) => l.includes("no-file-paths"));
check(lines.length === 1, "expected one no-file-paths line:\n" + r.out);
check(lines[0].includes("02-logout"), "line does not name 02-logout: " + lines[0]);
check(lines[0].includes("src/auth/logout.ts") && /line \d+/.test(lines[0]), "line lacks the path or line number: " + lines[0]);
check(!r.stdout.split("\n").some((l) => l.includes("01-login")), "a line names 01-login:\n" + r.out);
check(/^1 failure$/m.test(r.stdout), "count line wrong:\n" + r.out);
check(r.code === 1, `exit ${r.code}`);
