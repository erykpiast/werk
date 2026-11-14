import { check, finish, project } from "./b10-lib.ts";
const p = project();
p.decided("Q");
p.run("add O", "add", "Q:opt0", "--kind", "option", "--title", "Option O", "--why_not", "Costs more");
p.run("accept O", "accept", "Q:opt0", "--actor", "you");
p.run("link O", "link", "Q:opt0", "Q", "--type", "alternative_to");
const r = p.werk("remove", "Q:opt0");
check(r.code !== 0 && /no option/i.test(r.all), `refused, Q would have no option: ${r.all}`);
check(p.show("Q").includes("Option O"), "Q still has O");
p.card("R", ["--who", "me"]);
p.run("decide R without kill", "status", "R", "decided"); // may refuse; checked below
p.run("propose title", "propose", "R", "--title", "New title");
const a = p.werk("accept", "R", "--actor", "you");
check(a.code !== 0 && /kill criterion/i.test(a.all), `accept refused naming kill criterion: ${a.all}`);
const s = p.show("R");
check(s.includes("Title of R") && /decided/.test(s), `R keeps title and stays decided: ${s}`);
finish();
