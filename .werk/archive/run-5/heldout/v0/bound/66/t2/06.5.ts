import { check, finish, logLen, project, realCard } from "./lib-B.ts";

const p = project();
realCard(p, "p", ["--parent", "what"]);
const n = logLen(p);
let r = p.werk("edit", "p", "--unchallenged");
let t = r.out + r.err;
check(r.code !== 0 && /--unchallenged "<why>"/.test(t), `bare flag refused, prints the form with a reason: ${t}`);
check(logLen(p) === n, "no new event");
r = p.werk("edit", "p", "--unchallenged", "No other option was weighed.");
check(r.code === 0, `with a reason succeeds: ${r.out}${r.err}`);
check(p.show("p").includes("No other option was weighed."), `show prints the reason: ${p.show("p")}`);
finish();
