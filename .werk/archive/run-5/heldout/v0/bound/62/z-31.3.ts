import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, ticketDir, ticketText, werk } from "./z-lib.ts";
const d = ticketDir({ "01-login.md": ticketText({ stories: "1, 2" }), "02-logout.md": ticketText({ stories: "2, 9" }) });
writeFileSync(join(d, "spec.md"), "1. As a person, I log in\n2. As a person, I log out\n3. As a person, I reset\n");
const r = werk(d, ["ticket", "check", "tickets", "--spec", "spec.md"]);
const lines = r.out.trim().split("\n").filter((l) => !/^\d+ failures?$/.test(l));
check(lines.length === 2 && lines.every((l) => l.startsWith("ticket set") && /stories/.test(l)), "two ticket set stories lines: " + r.out);
check(lines.some((l) => /story 3/.test(l) && /no ticket/.test(l)), "story 3 line: " + r.out);
check(lines.some((l) => /story 9/.test(l) && /lacks|not in/.test(l)), "story 9 line: " + r.out);
// The failure's own list of tickets that must not start is not printed; read it from the check.
const { checkTickets } = await import("../src/tickets/check.ts");
const fs = checkTickets(
	[{ file: "01-login.md", text: ticketText({ stories: "1, 2" }) }, { file: "02-logout.md", text: ticketText({ stories: "2, 9" }) }],
	{ stories: [1, 2, 3] },
);
check(fs.length === 2 && fs.every((f) => f.names.length === 0), "a ticket is named as blocked: " + JSON.stringify(fs));
check(r.code === 1, "exit 1 got " + r.code);
