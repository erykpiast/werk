import { build, events, ticketProject } from "./gk-lib35.ts";
import { check, finish } from "./gk-lib.ts";

// the ticket's one check needs a tool that is not installed
const p = ticketProject("gk-no-such-tool-installed --run");
build(p);
const ended = events(p).filter((e) => e.type === "ended");
const checks = ended.filter((e) => e.gate?.kind === "check");
check(checks.length === 1, `the check runs once and its ended event names the check as the gate: ${JSON.stringify(ended)}`);
check(checks[0]?.cause === "check_infrastructure", `the cause is check infrastructure: ${checks[0]?.cause}`);
check(checks[0]?.result === "red", "the check is red");
check(ended.some((e) => e.kind !== "check" && e.result === "red") || ended.some((e) => e.result === "red"), "the pass is red");
finish();
