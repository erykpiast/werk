import { build, events, ticketProject } from "./hh-lib35.ts";
import { check, finish } from "./hh-lib.ts";
const p = ticketProject();
// the ticket's check needs a tool that is not installed
const r = p.werk("ticket", "check", "app/01", "--spec", "does-not-exist.md");
console.log(r.all.split("\n")[0]);
build(p, {});
const ended = events(p).filter((e) => e.type === "ended");
const checks = ended.filter((e) => e.gate === "check");
check(checks.length === 1, `the check runs once and its ended event names the gate: ${JSON.stringify(ended)}`);
check(checks[0]?.cause === "check-infrastructure" || /infrastructure/.test(String(checks[0]?.cause)), "cause is check infrastructure");
check(ended.some((e) => e.result === "red"), "the pass is red");
finish();
