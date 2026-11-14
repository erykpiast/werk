import { done, ok, project, werk } from "./t9-lib.ts";
import { ticket, writeTickets } from "./t9-lib31.ts";

const p = project();
const folder = writeTickets(p.dir, {
	"01-login.md": ticket({ title: "Login", blocked_by: "2" }),
	"02-logout.md": ticket({ title: "Logout", blocked_by: "1" }),
	"03-profile.md": ticket({ title: "Profile" }),
});
const r = werk(p, ["ticket", "check", folder]);
ok(r.code === 1, `exit 1, got ${r.code}: ${r.all}`);
const lines = r.out.split("\n").filter((l) => l.includes("blocked_by"));
ok(lines.length === 1, `one blocked_by line: ${r.out}`);
ok(/01-login/.test(lines[0] ?? "") && /02-logout/.test(lines[0] ?? ""), `line names both: ${lines[0]}`);
ok(!r.out.includes("03-profile"), `03-profile not named: ${r.out}`);
ok(/^1 failure$/m.test(r.out), `count line 1 failure: ${r.out}`);
done();
