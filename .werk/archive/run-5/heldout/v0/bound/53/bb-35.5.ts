// Bound to the real pipelog writer and fold (src/pipelog): no command line reads the log yet.
import { check, cost, finish, pipe } from "./bb-G-lib.ts";
const t = pipe();
const build = t.writer.start({ run: "run-1", kind: "build" });
const session = t.writer.start({ run: "run-1", kind: "session" });
session.end({ result: "green", cost: cost(1) });
build.end({ result: "green" });
const before = t.raw();
t.writer.correctCost(session.id, cost(2.5));
const f = t.read();
const s = f.steps.find((x) => x.step === session.id);
check(s?.cost?.usd === 2.5, `session shows the new cost: ${JSON.stringify(s?.cost)}`);
const after = t.raw();
check(after.startsWith(before), "the earlier log lines are unchanged");
const endedLine = after.split("\n").find((l) => l.includes('"ended"') && l.includes(session.id)) ?? "";
check(JSON.parse(endedLine).cost.usd === 1, "the first cost event of the session is still in the log");
const total = f.steps.filter((x) => x.run === "run-1").reduce((n, x) => n + (x.cost?.usd ?? 0), 0);
check(total === 2.5, `total cost of the build uses the new cost one time: ${total}`);
finish();
