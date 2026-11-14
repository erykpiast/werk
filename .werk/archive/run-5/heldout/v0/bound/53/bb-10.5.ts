import { check, finish, need, project } from "./bb-D-lib.ts";

const p = project();
p.card("q", ["--who", "you"]);
need(p.run("add", "o", "--kind", "option", "--title", "Option O", "--why_not", "Too slow.").code === 0, "add O");
need(p.run("accept", "o", "--actor", "you").code === 0, "accept O");
need(p.run("link", "o", "q", "--type", "alternative_to").code === 0, "link O to Q");
need(p.run("kill", "q", "--form", "revisit").code === 0, "kill Q");
need(p.run("status", "q", "decided").code === 0, "decide Q");

const un = p.run("unlink", "o", "q", "--type", "alternative_to");
check(un.code !== 0 && /no option/.test(un.all), `unlink O refused, no option (exit ${un.code}):\n${un.all}`);
check(/alternative_to <- o/.test(p.show("q")), `Q still has O:\n${p.show("q")}`);

// R: a decided card with no kill criterion: the top card "how" is decided at init and has none.
const r0 = p.show("how");
need(/\[decided\]/.test(r0) && !/kill criteria/.test(r0), `how decided, no kill criterion:\n${r0}`);
const title = "A new title for how";
need(p.run("propose", "how", "--title", title).code === 0, "agent proposes new title");
const acc = p.run("accept", "how", "--actor", "you");
check(acc.code !== 0 && /kill/i.test(acc.all), `accept refused, names kill criterion (exit ${acc.code}):\n${acc.all}`);
const after = p.show("how");
check(after.includes("How we build it") && !after.includes(title), `R keeps old title:\n${after}`);
check(/\[decided\]/.test(after), `R stays decided:\n${after}`);
finish();
