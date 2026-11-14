import { done, ok, project, werk } from "./t9-lib.ts";

const p = project();
const r = werk(p, ["ticket", "check", "no-such-tickets"]);
ok(r.code === 2, `exit 2, got ${r.code}: ${r.all}`);
ok(/cannot/i.test(r.all), `message says the checks cannot run: ${r.all}`);
ok(!/\b0 failures\b/.test(r.all) && !/\bpass/i.test(r.all), `no pass or zero count: ${r.all}`);
done();
