import { check, finish, need, project, spoken } from "./bb-E-lib.ts";

const p = project();
need(p.run("add", "pricing-model", "--title", "Pricing model", "--why", "w").code === 0, "add card");
p.chat("pricing", [
	spoken("Hello"),
	spoken("We pick a grid.", { speaker: "agent" }),
	spoken("pick a grid", { kind: "tool_result" }),
]);
const rollup = () => p.run("show", "pricing-model").out.split("\n").find((l) => l.startsWith("rollup:")) ?? "";
const before = rollup();
const linesBefore = p.logLines().length;

let r = p.run("quote", "pricing-model", "pricing", "pick a grid");
check(r.code === 0, `quote: ${r.all}`);
check(r.out.includes("pricing-model:ex1"), `no excerpt id ex1: ${r.all}`);
check(/message 1\b/.test(r.out), `no message position 1: ${r.all}`);
check(/span 3 to 14\b/.test(r.out), `no span 3 to 14: ${r.all}`);
check(p.logLines().length === linesBefore + 1, "the quote did not write exactly one event");

const card = p.run("show", "pricing-model").out;
check(/supported_by -> pricing-model:ex1 \[held\]/.test(card), `card does not show the ghost excerpt:\n${card}`);
const ex = p.run("show", "pricing-model:ex1").out;
check(/pick a grid/.test(ex) && /kind: excerpt/.test(ex) && /proposed/.test(ex), `ghost excerpt page:\n${ex}`);
check(rollup() === before, `rollup changed: "${before}" -> "${rollup()}"`);
check(!/unchallenged/.test(rollup()), `an unchallenged count appeared: ${rollup()}`);

r = p.run("quote", "pricing-model", "pricing", "We pick");
check(r.code === 0 && r.out.includes("pricing-model:ex2"), `second quote: ${r.all}`);

r = p.run("accept", "pricing-model", "--actor", "you");
check(r.code === 0, `accept: ${r.all}`);
const real = p.run("show", "pricing-model:ex1").out;
check(/\[decided\]/.test(real) && !/ghost|proposed/.test(real), `excerpt is not a real node after the accept:\n${real}`);
const cited = p.run("show", "pricing-model").out.split("\n").find((l) => l.includes("supported_by -> pricing-model:ex1")) ?? "";
check(cited !== "" && !/\[held\]/.test(cited), `card does not cite the real excerpt: "${cited}"`);
finish();
