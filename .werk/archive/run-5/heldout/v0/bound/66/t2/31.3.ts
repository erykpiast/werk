import { check, checkFolder, ticket, failureLines, finish } from "./lib-G.ts";
const r = checkFolder(
	{ "01-login": ticket({ stories: "1, 2" }), "02-logout": ticket({ stories: "2, 9" }) },
	"1. As a person, I log in\n2. As a person, I log out\n3. As a person, I reset\n",
);
const f = failureLines(r.out);
check(f.length === 2 && f.every((l) => l.startsWith("ticket set") && /stories/.test(l)), "two ticket set/stories lines: " + r.all);
check(f.some((l) => /story 3/.test(l) && /no ticket/.test(l)), "story 3 has no ticket line: " + r.all);
check(f.some((l) => /story 9/.test(l) && /not in|lacks/.test(l)), "story 9 not in the spec line: " + r.all);
const { checkTickets } = await import("../../src/tickets/check.ts");
const fs = checkTickets(
	[{ file: "01-login.md", text: ticket({ stories: "1, 2" }) }, { file: "02-logout.md", text: ticket({ stories: "2, 9" }) }],
	{ stories: [1, 2, 3] },
);
check(fs.length === 2 && fs.every((x) => x.names.length === 0), "a ticket is named as blocked: " + JSON.stringify(fs));
check(r.code === 1, "exit 1, got " + r.code);
finish();
