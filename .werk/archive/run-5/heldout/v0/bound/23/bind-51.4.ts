import { check, finish, plannedTicket, project } from "./bind-lib.ts";
const p = project();
plannedTicket(p, "app/02");
const r = p.werk("change-request", "app/02", "--class", "plan", "--found", "review", "--why", "the card is silent on empty input");
check(r.code !== 0 && /app\/02 is (ready|not done)|finished build/.test(r.err), `refused with a message that app/02 is not done: ${r.code} ${r.err}`);
const l = p.werk("change-request", "app/02", "--list").out;
check(/no change requests/.test(l), `no record for app/02: ${l}`);
finish();
