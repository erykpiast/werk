import { check, project, werk } from "./z-lib.ts";
const r = werk(project(), ["ticket", "check", "no-such-tickets"]);
check(/cannot/i.test(r.out), "message says the checks cannot run: " + r.out);
check(!/\bpass/i.test(r.out) && !/^0 failures/m.test(r.out), "reports a pass or zero count: " + r.out);
check(r.code === 2, "exit 2 got " + r.code);
