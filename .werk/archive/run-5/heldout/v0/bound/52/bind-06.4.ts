import { check, finish, need, project, realCard } from "./bind-lib.ts";
const p = project();
// D is a decided card: the top card `how`.
realCard(p, "p", ["--body", "the old body"]);
need(p.werk("add", "g", "--title", "Ghost G", "--parent", "what").code === 0, "propose ghost g");
const rg = p.werk("retitle", "g", "New title");
check(rg.code === 1 && /discard/.test(rg.err) && /propose it again/.test(rg.err), `retitle ghost refused with discard-and-propose: ${rg.code} ${rg.err}`);
const rd = p.werk("retitle", "how", "New title");
check(rd.code === 1 && /decided/.test(rd.err), `retitle decided card refused: ${rd.code} ${rd.err}`);
// The message must name the operation that stages the change: a werk command that exists.
const named = rd.err.match(/werk (\w[\w-]*)/)?.[1];
const known = p.werk("--help").out;
check(named && new RegExp(`^\\s*${named}\\b`, "m").test(known), `the refusal names a proposal operation that exists (found ${named ?? "none"}): ${rd.err}`);
const t = p.werk("retitle", "p", "Seats are counted each month");
check(t.code === 0, `retitle open card works: ${t.err}`);
check(p.show("p").includes("Seats are counted each month"), "show p prints the new title");
const both = p.werk("edit", "p", "--body", "a new body", "--who", "you");
check(both.code === 1 && /one call writes one event/.test(both.err), `edit body and who refused: ${both.code} ${both.err}`);
check(p.show("p").includes("the old body") && !p.show("p").includes("a new body"), "show p still prints the old body");
const one = p.werk("edit", "p", "--body", "a new body");
check(one.code === 0, `edit body only works: ${one.err}`);
check(p.show("p").includes("a new body"), "show p prints the new body");
finish();
