import { check, finish, project } from "./zb-lib.ts";
const p = project();
// Q: who you, one option O, a kill criterion.
p.card("Q", ["--who", "you", "--parent", "what"]);
p.run("add O", "add", "Q:opt0", "--kind", "option", "--title", "Option O", "--why_not", "Costs more");
p.run("accept O", "accept", "Q:opt0", "--actor", "you");
p.run("link O", "link", "Q:opt0", "Q", "--type", "alternative_to");
p.run("kill Q", "kill", "Q", "--form", "revisit");
p.run("decide Q", "status", "Q", "decided");
const r = p.werk("remove", "Q:opt0", "--actor", "you");
check(r.code !== 0 && /no option|needs an option.*last/i.test(r.all), `refused, Q would have no option (exit ${r.code}): ${r.all}`);
check(p.show("Q").includes("Option O"), `Q still has O: ${p.show("Q")}`);
// R: a decided card with no kill criterion. The product's own top card "what" is decided and has none.
const before = p.show("what");
check(/status: decided/.test(before) && !/kill criteria/.test(before), `R has no kill criterion: ${before}`);
p.run("propose title", "propose", "what", "--title", "A new title for the requirements");
const a = p.werk("accept", "what", "--actor", "you");
check(a.code !== 0 && /kill criterion/i.test(a.all), `accept refused naming kill criterion (exit ${a.code}): ${a.all}`);
const s = p.show("what");
check(s.includes("What the product is and does") && /status: decided/.test(s), `R keeps its old title and stays decided: ${s}`);
finish();
