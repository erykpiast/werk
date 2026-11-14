import { check, checkFolder, finish, ticket } from "./bb-G-lib.ts";
const r = checkFolder(
	{ "01-login": ticket({ stories: "1, 2" }), "02-logout": ticket({ stories: "2, 9" }) },
	"# Spec\n\n1. A person signs in.\n2. A person signs out.\n3. A person sees a profile.\n",
);
const fails = r.out.trim().split("\n").filter((l) => !/^\d+ failures?$/.test(l));
check(fails.length >= 2 && fails.every((l) => l.startsWith("ticket set") && l.includes("stories")), `failure lines start with "ticket set" and check stories: ${r.out}`);
check(fails.some((l) => /story 3\b/.test(l) && /no ticket/.test(l)), `a line says story 3 has no ticket: ${r.out}`);
check(fails.some((l) => /story 9\b/.test(l) && /spec/.test(l)), `a line says story 9 is not in the spec: ${r.out}`);
check(!fails.some((l) => /01-login|02-logout/.test(l.replace(/^ticket set/, "")) && !/lists story/.test(l)) , "no ticket is named as blocked");
check(r.code === 1, `exit 1, got ${r.code}`);
finish();
