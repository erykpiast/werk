import { done, must, ok, project, werk } from "./lib-g5.ts";
import { ticketFolder, ticketText } from "./lib-g5.ts";
const p = project();
const t = ticketFolder({ "01-login": ticketText(), "02-logout": ticketText({ blocked_by: "1" }) });
const r = werk(p, ["ticket", "check", t.folder]);
ok(r.code === 0, "exit 0, got " + r.code + ": " + r.all);
ok(/\b0 failures\b/.test(r.out), "count line reports zero failures: " + r.all);
ok(r.out.trim().split("\n").length === 1, "no failure line is printed: " + r.all);
done();
