import { check, finish, need, project } from "./m-lib.ts";
const p = project();
const add = (...args: string[]) => p.werk("add", ...args);
need(add("c", "--title", "We charge per seat").code === 0, "add c");
need(add("churn", "--kind", "source", "--title", "Churn study").code === 0, "add churn");
need(add("s", "--kind", "source", "--title", "Pricing survey").code === 0, "add s");
need(add("d", "--title", "The invoice shows the seat count").code === 0, "add d");
need(p.werk("link", "c", "churn", "--type", "supported_by").code === 0, "c cites churn");
need(p.werk("link", "c", "s", "--type", "supported_by").code === 0, "c cites s");
need(p.werk("link", "d", "s", "--type", "supported_by").code === 0, "d cites s");
// The ghost excerpt quoted for c: an excerpt is a node of kind excerpt that cites c.
const ex = add("ex", "--kind", "excerpt", "--title", "Quote for c", "--parent", "c");
const excerpt = check(ex.code === 0, `a ghost excerpt can be proposed for c: ${ex.err}${ex.out}`);
if (excerpt) p.werk("link", "ex", "c", "--type", "supported_by");

const gone = (id: string) => p.werk("show", id).code !== 0;
check(p.werk("discard", "c").code === 0, "discard c works");
check(gone("c"), "c leaves the map");
check(gone("churn"), "Churn study leaves the map");
if (excerpt) check(gone("ex"), "the excerpt leaves the map");
check(/ghost/.test(p.show("s")), `s is still a ghost:\n${p.show("s")}`);
const dShown = p.show("d");
check(/ghost/.test(dShown) && /supported_by -> s/.test(dShown), `d is a ghost and cites s:\n${dShown}`);
check(p.werk("accept", "d", "--actor", "you").code === 0, "accept d");
const after = p.show("d");
check(!/ghost/.test(after), `d is real:\n${after}`);
check(!/ghost/.test(p.show("s")), "s is real");
check(/supported_by -> s(?! \[held\])/.test(after), `d shows s as proof:\n${after}`);
finish();
