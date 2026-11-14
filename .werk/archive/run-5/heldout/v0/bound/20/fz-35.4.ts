import { build, check, events, finish, ticketProject } from "./fz-b35.ts";
const p = ticketProject();
// The ticket's check needs a tool that is not installed. How a ticket names its check is the job of the build operation.
build(p);
const ev = events(p);
const checks = ev.filter((e) => e.type === "started" && e.kind === "check");
check(checks.length === 1, `the check runs once: ${checks.length}`);
const ended = ev.filter((e) => e.type === "ended");
check(ended.some((e) => e.gate?.kind === "check"), "the ended event of the check names the check as the gate");
check(ended.some((e) => e.cause === "check_infrastructure"), "the ended event shows the cause check infrastructure");
check(ended.some((e) => e.result === "red"), "the pass is red");
finish();
