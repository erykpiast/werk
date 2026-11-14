import { check, finish, project } from "./lib.ts";
import { all, chat, spoken } from "./lib-E.ts";

const p = project();
check(p.werk("add", "pricing-model", "--title", "Pricing model").code === 0, "add card");
chat(p, "pricing", [
	spoken("Hello"),
	spoken("We pick a grid.", "agent"),
	{ speaker: "agent", time: "2026-01-01T00:00:00Z", session: "6ae61be7", kind: "tool_result", text: "pick a grid" },
]);
const before = all(p.werk("find"));
const r1 = p.werk("quote", "pricing-model", "pricing", "pick a grid");
check(r1.code === 0, `first quote works: ${all(r1)}`);
check(/pricing-model:ex1/.test(r1.out) && /message 1/.test(r1.out) && /span 3 to 14/.test(r1.out), `id ex1, message 1, span 3 to 14: ${all(r1)}`);
check(/pricing-model:ex1/.test(p.show("pricing-model")), `card shows excerpt: ${p.show("pricing-model")}`);
const ex = p.show("pricing-model:ex1");
check(/pick a grid/.test(ex) && /ghost|proposed/.test(ex), `excerpt is a ghost with the words: ${ex}`);
check(all(p.werk("find")) === before, "no open card added");
const what = p.show("what");
check(!/unchallenged/.test(what) || /\b0 unchallenged/.test(what), `no unchallenged count: ${what}`);
const r2 = p.werk("quote", "pricing-model", "pricing", "We pick");
check(r2.code === 0 && /pricing-model:ex2/.test(r2.out), `second quote ex2: ${all(r2)}`);
check(p.werk("accept", "pricing-model", "--actor", "you").code === 0, "accept");
const ex1 = p.show("pricing-model:ex1");
check(!/ghost|proposed/.test(ex1) && /pick a grid/.test(ex1), `excerpt real: ${ex1}`);
check(/supported_by -> pricing-model:ex1(?! \[held\])/.test(p.show("pricing-model")), `card cites real excerpt: ${p.show("pricing-model")}`);
finish();
