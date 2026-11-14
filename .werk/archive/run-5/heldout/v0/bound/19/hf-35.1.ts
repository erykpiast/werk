// 35.1: a built step shows its start, end and cost in the pipeline log.
import { check, finish } from "./hf-lib.ts";
import { build, events, ticketProject } from "./hf-lib35.ts";

const p = await ticketProject();
build(p);
const ev = events(p);
const started = ev.filter((e) => e.type === "started");
const ended = ev.filter((e) => e.type === "ended");
check(started.length > 0, "the log holds started events");
check(started.every((s) => ended.some((e) => e.step === s.step)), "each step has an ended event");
check(new Set(started.map((e) => e.run)).size === 1, `all events share one run id: ${[...new Set(started.map((e) => e.run))]}`);
for (const e of ended) {
	check(typeof e.wallMs === "number" && e.result !== undefined, `the ended event shows wall time and result: ${JSON.stringify(e)}`);
}
check(ended.some((e) => e.cost?.tokens && typeof e.cost.usd === "number"), "an ended event shows the cost with its token breakdown");
const at = started.map((e) => e.at as string);
check(at.every((a, i) => i === 0 || (at[i - 1] as string) <= a), "the steps are in the order in which they ran");
finish();
