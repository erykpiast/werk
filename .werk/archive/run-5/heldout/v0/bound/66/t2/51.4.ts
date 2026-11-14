import { check, finish, plannedTicket, project } from "./lib.ts";
const p = project();
plannedTicket(p, "app/02");
const a = p.werk("change-request", "app/02", "--class", "plan", "--found", "review", "--why", "the card is silent on empty input");
check(a.code !== 0, `refused ${a.code}`);
check(/app\/02 is \w+/.test(a.err) && /not done|needs a finished build/.test(a.err), `msg: ${a.err}`);
const l = p.werk("change-request", "app/02", "--list");
check(/no change requests/.test(l.out), `list: ${l.out}`);
finish();
