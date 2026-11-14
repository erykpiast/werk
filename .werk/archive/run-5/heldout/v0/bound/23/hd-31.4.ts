import { check, finish, project, tmp } from "./hd-lib.ts";
import { lines, ticketFolder, ticketText } from "./hd-lib-I.ts";
const p = project();
const dir = ticketFolder({
	"01-login.md": ticketText({ title: "A person can log in", blocked_by: "2" }),
	"02-logout.md": ticketText({ title: "A person can log out", blocked_by: "1" }),
	"03-profile.md": ticketText({ title: "A person can see a profile" }),
});
const r = p.werk("ticket", "check", dir);
console.log(r.all);
const ls = lines(r);
const fl = ls.filter((l) => l.includes("blocked_by"));
check(fl.length === 1, `one failure line with blocked_by, saw ${fl.length}`);
check(fl[0]?.includes("01-login") && fl[0]?.includes("02-logout"), `the line names both tickets: ${fl[0]}`);
check(!ls.some((l) => l.includes("03-profile")), "no failure line names 03-profile");
check(ls.some((l) => l.trim() === "1 failure"), "count line reports one failure");
check(r.code === 1, `exit code is 1, saw ${r.code}`);
finish();
