import { check, finish, ok, project } from "./bw-lib.ts";

const p = project();
ok(p, "add", "c", "--title", "We charge per seat");
ok(p, "add", "churn", "--kind", "source", "--title", "Churn study");
ok(p, "add", "s", "--kind", "source", "--title", "Pricing survey");
ok(p, "add", "d", "--title", "The invoice shows the seat count");
ok(p, "link", "c", "churn", "--type", "supported_by");
ok(p, "link", "c", "s", "--type", "supported_by");
ok(p, "link", "d", "s", "--type", "supported_by");
// The ghost excerpt quoted for c is a node of kind excerpt that cites c.
const ex = p.werk("add", "ex", "--kind", "excerpt", "--title", "Quote for c", "--parent", "c");
const excerpt = check(ex.code === 0, `an agent proposes a ghost excerpt for c: ${ex.err.split("\n")[0]}`);
if (excerpt) ok(p, "link", "ex", "c", "--type", "supported_by");

const gone = (id: string) => p.werk("show", id).code !== 0;
const d = p.werk("discard", "c");
check(d.code === 0, `discard c: ${d.err}`);
check(gone("c"), "c leaves the map");
check(gone("churn"), "Churn study leaves the map");
if (excerpt) check(gone("ex"), "the excerpt leaves the map");
check(/ghost/.test(p.show("s")), `S is still a ghost:\n${p.show("s")}`);
const dShown = p.show("d");
check(/ghost/.test(dShown) && /supported_by -> s/.test(dShown), `D is still a ghost and cites S:\n${dShown}`);
const a = p.werk("accept", "d", "--actor", "you");
check(a.code === 0, `accept d: ${a.err}`);
const after = p.show("d");
check(!/ghost/.test(after), `D is real:\n${after}`);
check(!/ghost/.test(p.show("s")), "S is real");
check(/supported_by -> s(?! \[held\])/.test(after), `D shows S as its proof:\n${after}`);
finish();
