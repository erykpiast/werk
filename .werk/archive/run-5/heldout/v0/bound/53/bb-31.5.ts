import { check, finish, project } from "./bb-G-lib.ts";
const p = project();
const r = p.werk("ticket", "check", "no-such-tickets");
const all = r.out + r.err;
check(/cannot|can't|not/i.test(r.err) && r.err.trim() !== "", `a message says the checks cannot run: ${all}`);
check(!/\bpass(ed)?\b/i.test(all) && !/^0 failures$/m.test(all), `no pass or zero count in output: ${all}`);
check(r.code === 2, `exit 2, got ${r.code}`);
finish();
