import { build, check, events, finish, ticketProject } from "./fz-b35.ts";
const p = ticketProject();
build(p);
const ev = events(p);
const started = ev.filter((e) => e.type === "started");
const ended = ev.filter((e) => e.type === "ended");
check(started.length > 0, "the pipeline log holds steps");
check(started.length === ended.length && started.every((s) => ended.some((e) => e.step === s.step)), `each step has a started and an ended event: ${started.length}/${ended.length}`);
check(new Set(started.map((e) => e.run)).size === 1, "all events of this build share one run id");
for (const e of ended) {
	check(typeof e.wallMs === "number" && e.result !== undefined, `an ended event shows wall time and result: ${JSON.stringify(e)}`);
}
check(ended.some((e) => e.cost?.tokens && typeof e.cost.usd === "number"), "an ended event shows the cost with its token breakdown");
const order = started.map((e) => e.at as string);
check(order.every((a, i) => i === 0 || (order[i - 1] as string) <= a), "the steps are in the order in which they ran");
finish();
