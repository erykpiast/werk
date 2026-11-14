import { build, events, ticketProject } from "./gk-lib35.ts";
import { check, finish } from "./gk-lib.ts";

const p = ticketProject();
build(p);
const ev = events(p);
const started = ev.filter((e) => e.type === "started");
const ended = ev.filter((e) => e.type === "ended");
check(started.length > 0, "the build wrote started events");
for (const s of started) check(ended.some((e) => e.step === s.step), `step ${s.step} has an ended event`);
check(new Set(ev.filter((e) => e.run).map((e) => e.run)).size === 1, "all events of the build show the same run id");
for (const e of ended) {
	check(typeof e.wallMs === "number", `an ended event shows the wall time: ${JSON.stringify(e)}`);
	check(e.result !== undefined, "an ended event shows the result");
}
check(ended.some((e) => e.cost?.tokens && typeof e.cost.usd === "number"), "an ended event shows the cost with its token breakdown");
const order = started.map((e) => e.at as string);
check(order.every((a, i) => i === 0 || (order[i - 1] as string) <= a), "the steps are listed in the order in which they ran");
finish();
