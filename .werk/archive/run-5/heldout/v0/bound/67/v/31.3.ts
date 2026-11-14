import { done, ok, project, werk, ticketFolder, ticketText } from "./lib-g5.ts";
const p = project();
const t = ticketFolder(
	{ "01-login": ticketText({ stories: "1, 2" }), "02-logout": ticketText({ stories: "2, 9" }) },
	"1. As a person, I log in\n2. As a person, I log out\n3. As a person, I reset\n",
);
const r = werk(p, ["ticket", "check", t.folder, "--spec", t.specPath!]);
const lines = r.out.trim().split("\n").filter((l) => !/^\d+ failures?$/.test(l));
ok(lines.length === 2 && lines.every((l) => l.startsWith("ticket set") && /stories/.test(l)), "two ticket set stories lines: " + r.all);
ok(lines.some((l) => /story 3/.test(l) && /no ticket/.test(l)), "a line says story 3 has no ticket: " + r.all);
ok(lines.some((l) => /story 9/.test(l) && /lacks|not in/.test(l)), "a line says story 9 is not in the spec: " + r.all);
// The list of tickets a failure names as blocked is not printed; read it from the check itself.
const { checkTickets } = await import("../../src/tickets/check.ts");
const fs = checkTickets(
	[
		{ file: "01-login.md", text: ticketText({ stories: "1, 2" }) },
		{ file: "02-logout.md", text: ticketText({ stories: "2, 9" }) },
	],
	{ stories: [1, 2, 3] },
);
ok(fs.length === 2 && fs.every((f) => f.names.length === 0), "a ticket is named as blocked: " + JSON.stringify(fs));
ok(r.code === 1, "exit 1, got " + r.code);
done();
