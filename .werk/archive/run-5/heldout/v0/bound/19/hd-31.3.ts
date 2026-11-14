import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, finish, project, tmp } from "./hd-lib.ts";
import { lines, ticketFolder, ticketText } from "./hd-lib-I.ts";
const p = project();
const dir = ticketFolder({
	"01-login.md": ticketText({ title: "A person can log in", stories: "1, 2" }),
	"02-logout.md": ticketText({ title: "A person can log out", stories: "2, 9" }),
});
const spec = join(tmp("hd-spec-"), "spec.md");
writeFileSync(spec, "# Spec\n\n## Stories\n\n1. A person logs in.\n2. A person logs out.\n3. A person sees a profile.\n");
const r = p.werk("ticket", "check", dir, "--spec", spec);
console.log(r.all);
const ls = lines(r);
const set = ls.filter((l) => l.startsWith("ticket set") && l.includes("stories"));
check(set.length >= 1, "a failure line starts with 'ticket set' and has check 'stories'");
check(set.some((l) => /story 3\b/.test(l) && /no ticket/.test(l)), `a line says story 3 has no ticket: ${set}`);
check(set.some((l) => /story 9\b/.test(l) && /not in the spec|lacks/.test(l)), `a line says story 9 is not in the spec: ${set}`);
check(!set.some((l) => l.includes("01-login") || l.includes("02-logout.md") && /blocked/.test(l)), "no ticket is named as blocked");
check(!ls.some((l) => /blocked/.test(l) && /\.md/.test(l) && !l.startsWith("ticket set")), "no ticket-file failure line");
check(r.code === 1, `exit code is 1, saw ${r.code}`);
finish();
