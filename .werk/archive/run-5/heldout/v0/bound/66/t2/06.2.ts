import { check, finish, logLen, project, realCard } from "./lib-B.ts";

const p = project();
realCard(p, "a", ["--parent", "what"]);
realCard(p, "a1", ["--parent", "a"]);
const why = "Because of a reason.";
const n = logLen(p);
let r = p.werk("link", "a1", "a", "--type", "depends_on", "--why", why);
let t = r.out + r.err;
check(r.code !== 0 && /ancestor/.test(t) && /tree already says it|refines/.test(t), `ancestor refused with already-stated hint: ${t}`);
r = p.werk("link", "a", "a1", "--type", "depends_on", "--why", why);
t = r.out + r.err;
check(r.code !== 0 && /descendant/.test(t), `descendant refused: ${t}`);
r = p.werk("link", "a1", "a1", "--type", "depends_on", "--why", why);
t = r.out + r.err;
check(r.code !== 0 && /itself/.test(t), `self refused with "itself": ${t}`);
check(logLen(p) === n, "no event was written");
check(!p.show("a").includes("depends_on") && !p.show("a1").includes("depends_on"), `no depends_on link listed: ${p.show("a")} ${p.show("a1")}`);
finish();
