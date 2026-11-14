import { check, ticketDir, ticketText, werk } from "./z-lib.ts";
const d = ticketDir({ "01-login.md": ticketText(), "02-logout.md": ticketText({ blocked_by: "1" }) });
const r = werk(d, ["ticket", "check", "tickets"]);
check(r.code === 0, "exit 0: " + r.out + r.code);
check(r.out.trim() === "0 failures", "only a zero count line: " + r.out);
