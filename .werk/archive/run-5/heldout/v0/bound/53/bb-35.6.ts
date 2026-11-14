// Bound to the real pipelog fold (src/pipelog/fold.ts) on a log file written by hand.
import { writeFileSync } from "node:fs";
import { check, cost, finish, pipe } from "./bb-G-lib.ts";
const t = pipe();
const ev = [
	{ type: "started", step: "s1", run: "r1", kind: "session", at: "2026-01-01T00:00:00.000Z" },
	{ type: "ended", step: "s1", at: "2026-01-01T00:00:01.000Z", wallMs: 1000, result: "green", cost: cost(1) },
	{ type: "ended", step: "ghost", at: "2026-01-01T00:00:02.000Z", wallMs: 5, result: "green" },
];
writeFileSync(t.logPath, `${ev.map((e) => JSON.stringify(e)).join("\n")}\n`);
const f = t.read();
const s = f.steps.find((x) => x.step === "s1");
check(f.steps.length === 1 && !!s?.ended && s.cost?.usd === 1, `complete step shows started, ended and cost: ${JSON.stringify(f.steps)}`);
check(!f.steps.some((x) => x.step === "ghost"), "the ended event on line 3 is not a step");
check(f.setAside.length === 1 && f.setAside[0]?.line === 3 && /no started/.test(f.setAside[0].reason), `line 3 set aside with a plain reason: ${JSON.stringify(f.setAside)}`);
finish();
