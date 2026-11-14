import { check, finish } from "./fx-lib.ts";
import { build, events, withTicket } from "./fx-lib35.ts";

// The check needs a tool that is not installed.
const { p } = withTicket("werk-heldout-no-such-tool --run");
build(p);
const ev = events(p);
const kindOf = (step: string) => ev.find((e) => e.type === "started" && e.step === step)?.kind;
const checks = ev.filter((e) => e.type === "started" && e.kind === "check");
check(checks.length === 1, `the check ran once: ${checks.length} check steps`);
const ended = ev.filter((e) => e.type === "ended" && kindOf(e.step) === "check");
check(ended.length === 1, "one ended event of the check");
const e = ended[0];
check(e?.result === "red", `the check is red: ${e?.result}`);
check(e?.gate?.kind === "check", `the ended event names the check as the gate: ${JSON.stringify(e?.gate)}`);
check(e?.cause === "check_infrastructure", `the cause is check infrastructure: ${e?.cause}`);
const pass = ev.filter((x) => x.type === "ended" && kindOf(x.step) === "pass");
check(pass.length > 0 && pass.every((x) => x.result === "red"), "the pass is red");
const codeRan = ev.some((x) => x.type === "started" && x.kind === "session");
check(!codeRan, "the check fails before the code runs");
finish();
