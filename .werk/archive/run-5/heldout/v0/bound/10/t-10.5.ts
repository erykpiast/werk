import { check, finish, need, project } from "./t-lib.ts";
const p = project();
// Q: who decides is you, one option O, a kill criterion.
need(p.werk("add", "q", "--title", "Title of q", "--who", "you", "--body", "Q body.").code === 0, "add q");
need(p.werk("add", "q:o", "--kind", "option", "--title", "Option O", "--why_not", "Costly").code === 0, "add option o");
need(p.werk("link", "q:o", "q", "--type", "alternative_to").code === 0, "link o to q");
need(p.werk("kill", "q", "--form", "revisit").code === 0, "kill q");
need(p.werk("accept", "q", "--actor", "you").code === 0, "accept q");
need(p.werk("status", "q", "decided").code === 0, "decide q");
// The person removes the option O from Q: the removal operation of the map.
const rm = p.werk("remove", "q:o");
const text = rm.out + rm.err;
check(rm.code !== 0, `the removal of the option is refused: exit ${rm.code}: ${text}`);
check(/Q would have no option|q would have no option/i.test(text), `the output says q would have no option: ${text}`);
check(p.werk("show", "q:o").code === 0, "q still has o");
// The second half needs a decided card R with no kill criterion. The decide check and the log replay
// refuse such a card, so no command line can build it; this test binds the first half only.
finish();
