import { done, ok, project, werk } from "./t9-lib.ts";
import { ticket, writeTickets } from "./t9-lib31.ts";

const p = project();
const folder = writeTickets(p.dir, {
	"01-login.md": ticket({ title: "Login" }),
	"02-logout.md": ticket({ title: "Logout", stories: "2", build: "A person logs out.\nThe code lives in src/auth/logout.ts for now." }),
});
const r = werk(p, ["ticket", "check", folder]);
ok(r.code === 1, `exit 1, got ${r.code}: ${r.all}`);
const lines = r.out.split("\n").filter(Boolean);
const bad = lines.filter((l) => l.startsWith("02-logout") && l.includes("no-file-paths"));
ok(bad.length === 1, `one no-file-paths line for 02-logout: ${r.out}`);
ok(/src\/auth\/logout\.ts/.test(bad[0] ?? "") && /line \d+/.test(bad[0] ?? ""), `line shows path and line: ${bad[0]}`);
ok(!lines.some((l) => l.includes("01-login")), `no line names 01-login: ${r.out}`);
ok(/^1 failure$/m.test(r.out), `count line 1 failure: ${r.out}`);
done();
