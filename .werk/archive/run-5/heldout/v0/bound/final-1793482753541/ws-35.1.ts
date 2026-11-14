import { build, check, events, finish, ticketProject } from "./ws-lib35.ts";

const p = ticketProject();
build(p);
const ev = events(p);
const started = ev.filter((e) => e.type === "started");
const ended = ev.filter((e) => e.type === "ended");
check(started.length > 0, "the pipeline log holds steps");
check(started.every((s) => ended.some((e) => e.step === s.step)), "each step shows a started event and an ended event");
check(new Set(started.map((e) => e.run)).size === 1, "all events of this build show one run id");
for (const e of ended) check(typeof e.wallMs === "number" && e.result !== undefined, `an ended event shows wall time and result: ${JSON.stringify(e)}`);
check(ended.some((e) => (e.cost as { tokens?: object } | undefined)?.tokens !== undefined), "an ended event shows cost with its token breakdown");
const at = started.map((e) => String(e.at));
check(at.every((a, i) => i === 0 || (at[i - 1] as string) <= a), "the steps are in the order in which they ran");
finish();
