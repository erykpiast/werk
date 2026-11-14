import { check } from "./z-lib.ts";
import { checkFolder, ticket } from "./z-lib31.ts";
const r = checkFolder(
	{ "01-login": ticket({ stories: "1, 2" }), "02-logout": ticket({ stories: "2, 9" }) },
	"# Spec\n\n1. Sign in.\n2. Sign out.\n3. Show the profile.\n",
);
const lines = r.stdout.split("\n").filter((l) => l.startsWith("ticket set") && l.includes("stories"));
check(lines.some((l) => /story 3\b/.test(l) && /no ticket/.test(l)), "no line says story 3 has no ticket:\n" + r.out);
check(lines.some((l) => /story 9\b/.test(l) && /spec/.test(l)), "no line says story 9 is not in the spec:\n" + r.out);
check(lines.length === 2, "expected two stories lines:\n" + r.out);
check(r.code === 1, `exit ${r.code}`);
