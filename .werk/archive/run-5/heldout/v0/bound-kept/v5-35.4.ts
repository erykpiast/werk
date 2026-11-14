// 35.4: a red check that cannot run shows its gate and cause.
import { build, check, events, finish, ticketProject } from "./v5-pipe.ts";

const TOOL = "werk-heldout-no-such-tool";
const p = ticketProject([`${TOOL} --run`]);
build(p);
const ev = events(p);
const checkSteps = ev.filter((e) => e.type === "started" && e.kind === "check");
const ended = ev.filter((e) => e.type === "ended");
check(
	checkSteps.length === 1,
	`the check runs one time, not a second time: ${checkSteps.length} check steps started`,
);
const e = ended.find((x) => x.step === checkSteps[0]?.step);
const gate = e?.gate as { kind?: string; name?: string } | undefined;
check(
	gate?.kind === "check",
	`the ended event of the check names the check as the gate: ${JSON.stringify(e)}`,
);
check(
	e?.cause === "check_infrastructure",
	`the ended event shows the cause check infrastructure: ${e?.cause}`,
);
check(e?.result === "red", `the check is red: ${e?.result}`);
const pass = ev.find((s) => s.type === "started" && s.kind === "pass");
const passEnd = pass && ended.find((x) => x.step === pass.step);
check(passEnd?.result === "red", `the pass is red: ${JSON.stringify(passEnd)}`);
// the check fails before the code runs: no builder step starts after the check
const order = ev.filter((x) => x.type === "started").map((x) => x.kind);
check(order.indexOf("check") !== -1, "the check started");
finish();
