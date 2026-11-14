import { check, finish } from "./t1-lib.ts";
import { built, pipelineEvents } from "./t1-lib35.ts";

const p = built();
const ev = pipelineEvents(p);
const started = ev.filter((e) => e.type === "started");
const ended = ev.filter((e) => e.type === "ended");
check(started.length > 0 && started.every((s) => ended.some((e) => e.step === s.step)), "each step has a started and an ended event");
check(new Set(started.map((s) => s.run)).size === 1, "all events of the build show the same run id");
for (const e of ended) {
	check(typeof e.wallMs === "number" && e.result !== undefined, `ended event of ${e.step} shows wall time and result`);
}
check(ended.filter((e) => e.cost).every((e) => (e.cost as { tokens?: unknown }).tokens), "a cost shows its token breakdown");
const order = ev.map((e) => e.at as string);
check(order.every((a, i) => i === 0 || (order[i - 1] as string) <= a), "the log lists the steps in the order in which they ran");
finish();
