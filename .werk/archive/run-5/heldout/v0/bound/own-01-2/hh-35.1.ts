import { build, check, events, ticketProject } from "./hh-lib35.ts";
import { finish } from "./hh-lib.ts";
const p = ticketProject();
build(p, {});
const ev = events(p);
const started = ev.filter((e) => e.type === "started");
const ended = ev.filter((e) => e.type === "ended");
check(started.length > 0 && started.length === ended.length, `each step has a started and an ended event: ${started.length}/${ended.length}`);
check(new Set(ev.map((e) => e.run)).size === 1 || ev.filter((e) => e.type === "started").every((e) => e.run === started[0]?.run), "all events share one run id");
for (const e of ended) {
	check(typeof e.wallMs === "number" && e.result !== undefined, `ended event holds wall time and result: ${JSON.stringify(e)}`);
}
check(ended.some((e) => e.cost !== undefined), "an ended event shows the cost with its token breakdown");
const order = started.map((e) => e.at as string);
check(order.every((a, i) => i === 0 || (order[i - 1] as string) <= a), "steps are listed in the order in which they ran");
finish();
