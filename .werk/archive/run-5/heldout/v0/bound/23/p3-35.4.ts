import { build, events, planned } from "./p3-35-lib.ts";
import { check, finish } from "./p3-lib.ts";

const p = planned("no-such-tool-p3-xyz --run");
build(p);
const all = events(p) as {
	type: string;
	step: string;
	kind?: string;
	result?: string;
	cause?: string;
	gate?: { kind: string; name?: string };
}[];
const kindOf = (step: string) =>
	all.find((e) => e.type === "started" && e.step === step)?.kind;
const checks = all.filter((e) => e.type === "started" && e.kind === "check");
check(
	checks.length === 1,
	`the check runs once, not a second time: ${checks.length} runs`,
);
const ended = all.find((e) => e.type === "ended" && kindOf(e.step) === "check");
check(
	ended?.gate?.kind === "check" && typeof ended.gate.name === "string",
	`the ended event names the check as the gate: ${JSON.stringify(ended?.gate)}`,
);
check(
	ended?.cause === "check_infrastructure",
	`the cause is check infrastructure: ${ended?.cause}`,
);
check(ended?.result === "red", `the check is red: ${ended?.result}`);
const pass = all.find((e) => e.type === "ended" && kindOf(e.step) === "pass");
check(pass?.result === "red", `the pass is red: ${pass?.result}`);
finish();
