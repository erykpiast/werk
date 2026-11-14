import { check, cr, finish, plannedTicket, project } from "./bb-H-lib.ts";
const p = project();
plannedTicket(p, "app/02");
const a = cr(p, "app/02", "--class", "plan", "--found", "review", "--why", "the card is silent on empty input");
check(a.code !== 0, `refused: ${a.code}`);
check(/app\/02 is (?!done)\w+.*finished build/.test(a.err), `message app/02 is not done: ${a.err}`);
const l = cr(p, "app/02", "--list");
check(l.code === 0 && /no change requests/.test(l.out), `no record: ${l.out}${l.err}`);
finish();
