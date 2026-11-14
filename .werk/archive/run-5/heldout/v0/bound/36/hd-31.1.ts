import { check, finish, project } from "./hd-lib.ts";
import { lines, ticketFolder, ticketText } from "./hd-lib-I.ts";
const p = project();
const dir = ticketFolder({
	"01-login.md": ticketText({ title: "A person can log in" }),
	"02-logout.md": ticketText({ title: "A person can log out", blocked_by: "1" }),
});
const r = p.werk("ticket", "check", dir);
console.log(r.all);
const ls = lines(r);
check(ls.some((l) => /^0 failures$/.test(l.trim())), "a count line reports zero failures");
check(ls.length === 1, `no failure line is printed (lines: ${JSON.stringify(ls)})`);
check(r.code === 0, `exit code is 0, saw ${r.code}`);
finish();
