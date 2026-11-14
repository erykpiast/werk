import { check, checkFolder, finish, ticket } from "./bb-G-lib.ts";
const r = checkFolder({
	"01-login": ticket(),
	"02-logout": ticket({ build: "A person signs out.\nThe handler lives in src/auth/logout.ts and clears the session." }),
});
const lines = r.out.trim().split("\n");
const fails = lines.filter((l) => !/^\d+ failures?$/.test(l));
check(fails.length === 1, `one failure line: ${r.out}`);
const f = fails[0] ?? "";
check(f.includes("02-logout") && f.includes("no-file-paths"), `failure for 02-logout with check no-file-paths: ${f}`);
check(f.includes("src/auth/logout.ts"), `line shows the path: ${f}`);
check(/line\s*\d+|:\d+|\b\d+\b/.test(f.replace("02-logout", "")), `line shows the line of the path: ${f}`);
check(!fails.some((l) => l.includes("01-login")), "no failure line names 01-login");
check(/^1 failure$/m.test(r.out), `count line reports one failure: ${r.out}`);
check(r.code === 1, `exit 1, got ${r.code}`);
finish();
