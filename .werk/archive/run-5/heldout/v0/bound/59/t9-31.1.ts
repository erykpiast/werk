import { done, ok, project, werk } from "./t9-lib.ts";
import { ticket, writeTickets } from "./t9-lib31.ts";

const p = project();
const folder = writeTickets(p.dir, {
	"01-login.md": ticket({ title: "Login", stories: "1" }),
	"02-logout.md": ticket({ title: "Logout", stories: "2", blocked_by: "1" }),
});
const r = werk(p, ["ticket", "check", folder]);
ok(r.code === 0, `exit 0, got ${r.code}: ${r.all}`);
ok(/^0 failures$/m.test(r.out), `count line says 0 failures: ${r.out}`);
ok(!/: (structure|no-file-paths|blocked_by|title|acceptance)/.test(r.out), `no failure line: ${r.out}`);
done();
