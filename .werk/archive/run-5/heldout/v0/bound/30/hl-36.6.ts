import { build, check, finish, flag, project, readyTicket, records, script, sessionLog } from "./hl-lib.ts";
const p = project();
readyTicket(p);
const r = p.werk(["gate", "t1"], { WERK_LOG: p.mapLog });
check(!/unknown verb|Usage: werk/.test(r.all), `the command line has a gate operation: ${r.all.split("\n")[0]}`);
check(false, "gate ran a check process (cannot be inspected without a gate operation)");
finish();
