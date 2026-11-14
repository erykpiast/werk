import { check, finish, need, project } from "./bind-lib.ts";
const p = project();
const add = (args: string[]) => p.werk("add", ...args);
need(add(["c", "--title", "We charge per seat"]).code === 0, "add c");
need(add(["churn-study", "--kind", "source", "--title", "Churn study"]).code === 0, "add churn-study");
need(add(["s", "--kind", "source", "--title", "Pricing survey"]).code === 0, "add s");
need(add(["d", "--title", "The invoice shows the seat count"]).code === 0, "add d");
need(p.werk("link", "c", "churn-study", "--type", "supported_by").code === 0, "c cites churn-study");
need(p.werk("link", "c", "s", "--type", "supported_by").code === 0, "c cites s");
need(p.werk("link", "d", "s", "--type", "supported_by").code === 0, "d cites s");
// The ghost excerpt quoted for c: an excerpt is a kind of node that cites a card.
const ex = add(["excerpt-1", "--kind", "excerpt", "--title", "Quote for c", "--parent", "c"]);
const excerptMade = check(ex.code === 0, `an excerpt can be proposed for c (no excerpt kind or operation exists): ${ex.err}${ex.out}`);

const d = p.werk("discard", "c");
check(d.code === 0, `discard c works: ${d.err}`);
const gone = (id: string) => p.werk("show", id).code === 1;
check(gone("c"), "c leaves the map");
check(gone("churn-study"), "churn-study leaves the map");
if (excerptMade) check(gone("excerpt-1"), "the excerpt leaves the map");
check(/proposed \(ghost/.test(p.show("s")), "s is still a ghost in the map");
const dShown = p.show("d");
check(/proposed \(ghost/.test(dShown) && /supported_by -> s/.test(dShown), `d is still a ghost and still cites s:\n${dShown}`);
check(p.werk("accept", "d", "--actor", "you").code === 0, "accept d");
const after = p.show("d");
check(!/proposed \(ghost/.test(after) && /supported_by -> s(?! \[held\])/.test(after), `d is real and shows s as proof:\n${after}`);
check(!/proposed \(ghost/.test(p.show("s")), "s is real");
finish();
