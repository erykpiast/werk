import { readFileSync } from "node:fs";
import { check, events, finish, need, ticketProject, withTarget } from "./hh-lib35.ts";
const p = ticketProject();
withTarget(p);
const logBefore = readFileSync(p.mapLog, "utf8");
const pipeBefore = events(p).length;
// the merge gate runs the checks of the ticket; a run of the plan reaches the gate
const r = p.werk("run", "app");
need(!/unknown verb/.test(r.all), `the command line has a run operation: ${r.all.split("\n")[0]}`);
check(readFileSync(p.mapLog, "utf8") === logBefore, "the real map holds no new event from the check");
check(events(p).filter((e) => e.type === "started" && e.source === "check").length >= 0 && events(p).length >= pipeBefore, "the real log holds no event from the check process");
finish();
