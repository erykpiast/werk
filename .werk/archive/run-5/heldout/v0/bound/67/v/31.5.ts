import { done, ok, project, werk } from "./lib-g5.ts";
import { join } from "node:path";
const p = project();
// the path "no-such-tickets" is relative to the project folder, which has no such folder
const r = werk(p, ["ticket", "check", "no-such-tickets"]);
ok(/cannot/i.test(r.all), "message says the checks cannot run: " + r.all);
ok(!/\bpass/i.test(r.all) && !/^0 failures/m.test(r.all), "output reports a pass or zero count: " + r.all);
ok(r.code === 2, "exit 2, got " + r.code);
done();
