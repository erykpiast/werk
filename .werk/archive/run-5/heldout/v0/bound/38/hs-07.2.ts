import { check, finish, need, project } from "./hs-lib.ts";

const p = project();
const add = (...args: string[]) => p.werk("add", ...args);
need(add("c", "--title", "We charge per seat").code === 0, "add C");
need(add("churn-study", "--kind", "source", "--title", "Churn study").code === 0, "add the source Churn study");
need(add("s", "--kind", "source", "--title", "Pricing survey").code === 0, "add the source S");
need(add("d", "--title", "The invoice shows the seat count").code === 0, "add D");
need(p.werk("link", "c", "churn-study", "--type", "supported_by").code === 0, "C cites Churn study");
need(p.werk("link", "c", "s", "--type", "supported_by").code === 0, "C cites S");
need(p.werk("link", "d", "s", "--type", "supported_by").code === 0, "D cites S");
// The ghost excerpt quoted for C: no excerpt kind or operation exists in this checkout (the excerpt is the job of v0/13).
const ex = add("excerpt-1", "--kind", "excerpt", "--title", "Quote for C", "--parent", "c");
const excerptMade = check(ex.code === 0, `a ghost excerpt can be quoted for C: ${ex.all}`);

const d = p.werk("discard", "c");
check(d.code === 0, `discard C works: ${d.all}`);
const gone = (id: string) => p.werk("show", id).code !== 0;
check(gone("c"), "C leaves the map");
check(gone("churn-study"), "Churn study leaves the map");
if (excerptMade) check(gone("excerpt-1"), "the excerpt leaves the map");
check(/proposed \(ghost/.test(p.show("s")), `S is still in the map as a ghost:\n${p.show("s")}`);
const dShown = p.show("d");
check(/proposed \(ghost/.test(dShown) && /supported_by -> s/.test(dShown), `D is still a ghost and still cites S:\n${dShown}`);
check(p.werk("accept", "d", "--actor", "you").code === 0, "the person accepts D");
const after = p.show("d");
check(!/proposed \(ghost/.test(after) && /supported_by -> s(?! \[held\])/.test(after), `D is real and shows S as its proof:\n${after}`);
check(!/proposed \(ghost/.test(p.show("s")), "S is real");
finish();
