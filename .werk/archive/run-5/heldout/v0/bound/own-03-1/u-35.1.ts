import { build, events, plan, project, target } from "./u-lib35.ts";
import { check, finish } from "./u-lib.ts";
const p = project();
plan(p);
target(p);
build(p);
const ev = events(p);
const started = ev.filter((e) => e.type === "started");
const ended = ev.filter((e) => e.type === "ended");
check(started.length > 0 && ended.length > 0, `the log has steps: ${ev.length} events`);
for (const s of started) check(ended.some((e) => e.step === s.step), `step ${s.step} (${s.kind}) has an ended event`);
for (const e of ended) check(started.some((s) => s.step === e.step), `ended ${e.step} has a started event`);
check(new Set(started.map((s) => s.run)).size === 1, `one run id: ${[...new Set(started.map((s) => s.run))]}`);
for (const e of ended) {
	check(typeof e.wallMs === "number", `ended ${e.step} has a wall time`);
	check(typeof e.result === "string", `ended ${e.step} has a result`);
	const k = started.find((s) => s.step === e.step)?.kind;
	if (k === "session" || k === "pass") check(e.cost?.tokens && typeof e.cost.usd === "number", `ended ${e.step} (${k}) has a cost with tokens`);
}
const order = ev.filter((e) => e.type === "started").map((e) => e.at);
check(order.every((a, i) => i === 0 || order[i - 1] <= a), "steps are in the order in which they ran");
finish();
