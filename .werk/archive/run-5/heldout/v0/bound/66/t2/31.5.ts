import { check, finish, project } from "./lib-G.ts";
const p = project();
const r = p.werk("ticket", "check", "no-such-tickets");
const all = r.out + r.err;
check(/cannot/i.test(all), "message says checks cannot run: " + all);
check(!/pass/i.test(all) && !/^0 failures/m.test(all), "reports pass or zero count: " + all);
check(r.code === 2, "exit 2, got " + r.code);
finish();
