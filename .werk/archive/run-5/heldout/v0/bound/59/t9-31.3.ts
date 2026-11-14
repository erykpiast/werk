import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { done, ok, project, werk } from "./t9-lib.ts";
import { ticket, writeTickets } from "./t9-lib31.ts";

const p = project();
const folder = writeTickets(p.dir, {
	"01-login.md": ticket({ title: "Login", stories: "1, 2" }),
	"02-logout.md": ticket({ title: "Logout", stories: "2, 9" }),
});
const spec = join(p.dir, "spec.md");
writeFileSync(spec, "# Spec\n\n1. A person logs in.\n2. A person logs out.\n3. A person sees a profile.\n");
const r = werk(p, ["ticket", "check", folder, "--spec", spec]);
ok(r.code === 1, `exit 1, got ${r.code}: ${r.all}`);
const lines = r.out.split("\n").filter((l) => l.startsWith("ticket set") && l.includes("stories"));
ok(lines.length >= 2, `ticket set stories lines: ${r.out}`);
ok(lines.some((l) => /story 3/.test(l) && /no ticket/.test(l)), `story 3 has no ticket: ${r.out}`);
ok(lines.some((l) => /story 9/.test(l) && /spec/.test(l)), `story 9 not in spec: ${r.out}`);
ok(!r.out.split("\n").some((l) => /^0[12]-/.test(l)), `no ticket file named by a failure line: ${r.out}`);
done();
