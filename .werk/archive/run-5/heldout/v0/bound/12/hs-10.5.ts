import { check, finish, need, project } from "./hs-lib.ts";

const p = project();
// Q: decided, who decides is you, one option O, a kill criterion; its parent what is decided.
p.card("q", ["--who", "you"]);
need(p.werk("add", "o", "--kind", "option", "--title", "Option O", "--why_not", "Too slow.").code === 0, "add option O");
need(p.werk("accept", "o", "--actor", "you").code === 0, "accept option O");
need(p.werk("link", "o", "q", "--type", "alternative_to").code === 0, "link O to Q");
need(p.werk("kill", "q", "--form", "revisit").code === 0, "kill Q");
const s = p.werk("status", "q", "decided");
need(s.code === 0, `decide Q: ${s.all}`);

const un = p.werk("unlink", "o", "q", "--type", "alternative_to");
check(un.code !== 0 && /no option/.test(un.all), `unlinking O from Q is refused and says Q would have no option (exit ${un.code}):\n${un.all}`);
const rm = p.werk("remove", "o", "--actor", "you");
check(rm.code !== 0 && /no option/.test(rm.all), `removing O is refused and says Q would have no option (exit ${rm.code}):\n${rm.all}`);
check(/alternative_to <- o/.test(p.show("q")), `Q still has O:\n${p.show("q")}`);

// R: a decided card with no kill criterion. The top card `how` is decided at init and has none.
const r0 = p.show("how");
need(/\[decided\]/.test(r0) && !/kill criteria/.test(r0), `how is decided and has no kill criterion:\n${r0}`);
const title = "A new title for how";
need(p.werk("propose", "how", "--title", title).code === 0, "an agent proposes a new title for R");
const acc = p.werk("accept", "how", "--actor", "you");
check(acc.code !== 0 && /kill/i.test(acc.all), `the accept is refused and names the missing kill criterion (exit ${acc.code}):\n${acc.all}`);
const after = p.show("how");
check(after.includes("How we build it") && !after.includes(title), `R keeps its old title:\n${after}`);
check(/\[decided\]/.test(after), `R stays decided:\n${after}`);
finish();
