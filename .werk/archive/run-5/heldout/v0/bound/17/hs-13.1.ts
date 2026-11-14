import { check, finish, project } from "./hs-lib.ts";
import { chat, spoken } from "./hs-lib13.ts";

const p = project();
p.werk("add", "pricing-model", "--title", "Pricing model");
chat(p, "pricing", [
	spoken("Hello"),
	spoken("We pick a grid.", "agent"),
	{ speaker: "agent", time: "2026-01-01T00:00:00Z", session: "6ae61be7", kind: "tool_result", text: "pick a grid" },
]);
const before = p.werk("find").all;
const r1 = p.werk("quote", "pricing-model", "pricing", "pick a grid");
check(r1.code === 0, `the first quote works: ${r1.all}`);
check(/pricing-model:ex1/.test(r1.out) && /message 1/.test(r1.out) && /span 3 to 14/.test(r1.out), `the agent sees id ex1, message 1, span 3 to 14: ${r1.all}`);
const card = p.show("pricing-model");
check(/pricing-model:ex1/.test(card), `the card shows the excerpt: ${card}`);
const ex = p.show("pricing-model:ex1");
check(/pick a grid/.test(ex) && /ghost|proposed/.test(ex), `the excerpt is a ghost with the words: ${ex}`);
check(p.werk("find").all === before, "the excerpt adds no open card");
const what = p.show("what");
check(!/unchallenged/.test(what) || /0 unchallenged/.test(what), `the excerpt adds no unchallenged count: ${what}`);
const r2 = p.werk("quote", "pricing-model", "pricing", "We pick");
check(r2.code === 0 && /pricing-model:ex2/.test(r2.out), `the second quote gives ex2: ${r2.all}`);
const a = p.werk("accept", "pricing-model", "--actor", "you");
check(a.code === 0, `accept: ${a.all}`);
const ex1 = p.show("pricing-model:ex1");
check(!/ghost|proposed/.test(ex1) && /pick a grid/.test(ex1), `the excerpt is real: ${ex1}`);
check(/supported_by -> pricing-model:ex1(?! \[held\])/.test(p.show("pricing-model")), `the card cites the real excerpt: ${p.show("pricing-model")}`);
finish();
