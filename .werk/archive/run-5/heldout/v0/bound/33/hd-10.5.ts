import { check, finish, need, project } from "./hd-lib.ts";
// Q: decided, who decides you, one option O, a kill criterion.
function withQ() {
	const p = project();
	p.decided("root");
	p.card("Q", ["--parent", "root", "--who", "you"]);
	need(p.werk("add", "O", "--kind", "option", "--title", "Option O", "--why_not", "costs more").code === 0, "add O");
	need(p.werk("link", "O", "Q", "--type", "alternative_to").code === 0, "link O");
	need(p.werk("accept", "O", "--actor", "you").code === 0, "accept O");
	need(p.werk("kill", "Q", "--form", "revisit").code === 0, "kill Q");
	need(p.werk("status", "Q", "decided").code === 0, "decide Q");
	need(/alternative_to <- O/.test(p.show("Q")), "Q has O");
	return p;
}
// The person takes the option away from Q, in each way the product offers: an unlink, and a remove of the node.
for (const [name, args] of [
	["unlink", ["unlink", "O", "Q", "--type", "alternative_to", "--actor", "you"]],
	["remove", ["remove", "O", "--actor", "you"]],
] as const) {
	const p = withQ();
	const r = p.werk(...args);
	check(r.code !== 0, `[${name}] the change is refused, saw exit ${r.code}: ${r.all}`);
	check(/option/i.test(r.all) && /Q/.test(r.all) && /MISSING|no option|would lose/.test(r.all), `[${name}] output says Q would have no option: ${r.all}`);
	const q = p.show("Q");
	check(/alternative_to <- O/.test(q), `[${name}] Q still has O: ${q}`);
}
// R: a decided card with no kill criterion (only the top cards are decided without one).
{
	const p = project();
	need(/\[decided\]/.test(p.show("how")) && !/kill criteria/.test(p.show("how")), "how is decided with no kill criterion");
	need(p.werk("propose", "how", "--title", "A new title for how").code === 0, "propose title");
	const a = p.werk("accept", "how", "--actor", "you");
	check(a.code !== 0, `accept refused, saw ${a.code}: ${a.all}`);
	check(/kill MISSING: no kill criterion/.test(a.all), `output names the missing kill criterion: ${a.all}`);
	const s = p.show("how");
	check(s.split("\n")[1] === "How we build it", `how keeps its old title: ${s}`);
	check(/card how\s+\[decided\]/.test(s), "how stays decided");
}
finish();
