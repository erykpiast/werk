import { chat, show, spoken } from "./t9-d-lib.ts";
import { done, ok, project, run, werk } from "./t9-lib.ts";

const p = project();
// The card is proposed, so the person's accept at the end is the first accept.
run(p, ["add", "pricing-model", "--title", "Pricing model"]);
chat(p, "pricing", [spoken("Hello"), spoken("We pick a grid.", "agent"), { kind: "tool_result", text: "pick a grid" }]);
const rollBefore = (show(p, "what").split("\n").find((l) => l.startsWith("rollup:")) ?? "");
const q = run(p, ["quote", "pricing-model", "pricing", "pick a grid"]);
ok(q.out.includes("pricing-model:ex1"), `excerpt id: ${q.out}`);
ok(/message 1\b/.test(q.out), `message position 1: ${q.out}`);
ok(/span 3 to 14/.test(q.out), `span 3 to 14: ${q.out}`);
const s = show(p, "pricing-model");
ok(/supported_by -> pricing-model:ex1 \[held\]/.test(s), `card lists the excerpt as held:\n${s}`);
const ex = show(p, "pricing-model:ex1");
ok(/ghost/.test(ex.split("\n")[0] ?? "") && ex.includes("pick a grid"), `ghost excerpt holds the words:\n${ex}`);
const rollAfter = show(p, "what").split("\n").find((l) => l.startsWith("rollup:")) ?? "";
ok(rollBefore === rollAfter && !/unchallenged/.test(rollAfter), `quote adds no card and no unchallenged: ${rollBefore} / ${rollAfter}`);
const q2 = run(p, ["quote", "pricing-model", "pricing", "We pick"]);
ok(q2.out.includes("pricing-model:ex2"), `second id: ${q2.out}`);
run(p, ["accept", "pricing-model", "--actor", "you"]);
const ex1 = show(p, "pricing-model:ex1");
ok(!/ghost/.test(ex1.split("\n")[0] ?? ""), `excerpt is real after accept:\n${ex1}`);
const s2 = show(p, "pricing-model");
ok(/supported_by -> pricing-model:ex1(?! \[held\])/.test(s2), `the card cites the excerpt as real:\n${s2}`);
done();
