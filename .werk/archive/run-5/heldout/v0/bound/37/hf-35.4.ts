// 35.4: a red check that cannot run shows its gate and cause.
import { check, finish } from "./hf-lib.ts";
import { build, events, ticketProject } from "./hf-lib35.ts";

const p = await ticketProject();
// The ticket's one check needs a tool that is not installed; the board log has no verb that sets it, so this
// step needs the build operation to exist before it can run.
build(p);
const ev = events(p);
const kindOf = (step: string) => ev.find((e) => e.type === "started" && e.step === step)?.kind;
const checks = ev.filter((e) => e.type === "ended" && kindOf(e.step) === "check");
check(checks.length === 1, `the check runs once: ${checks.length}`);
check(checks[0]?.gate?.kind === "check", `the ended event names the check as the gate: ${JSON.stringify(checks[0])}`);
check(checks[0]?.cause === "check_infrastructure", `the cause is check infrastructure: ${checks[0]?.cause}`);
check(ev.some((e) => e.type === "ended" && kindOf(e.step) === "pass" && e.result === "red"), "the pass is red");
finish();
