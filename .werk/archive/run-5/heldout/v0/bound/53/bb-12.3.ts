import { check, finish, need, project } from "./bb-E-lib.ts";

const p = project();
need(p.run("add", "seat", "--title", "We charge per seat", "--why", "One invoice for each seat, so billing is simple", "--who", "me").code === 0, "add seat");
need(p.run("accept", "seat", "--actor", "you").code === 0, "accept seat");
need(p.run("kill", "seat", "--form", "revisit").code === 0, "kill");
need(p.run("status", "seat", "decided").code === 0, "decide seat");
need(p.run("add", "invnum2", "--title", "Invoice numbers are sequential", "--why", "Auditors need a gapless order", "--who", "me").code === 0, "add invnum2");
need(p.run("accept", "invnum2", "--actor", "you").code === 0, "accept invnum2");
need(p.run("kill", "invnum2", "--form", "revisit").code === 0, "kill2");
need(p.run("status", "invnum2", "decided").code === 0, "decide invnum2");
need(p.run("add", "limits", "--title", "Seat limits", "--body", "A limit applies before the invoice is made").code === 0, "add limits");
need(p.run("accept", "limits", "--actor", "you").code === 0, "accept limits");
// a removed card (decided, then removed by the person) that holds both words
need(p.run("add", "gone", "--title", "Old seat plan", "--why", "an invoice rule", "--who", "me").code === 0, "add gone");
need(p.run("accept", "gone", "--actor", "you").code === 0, "accept gone");
need(p.run("kill", "gone", "--form", "revisit").code === 0, "kill gone");
need(p.run("status", "gone", "decided").code === 0, "decide gone");
const rm = p.run("remove", "gone", "--actor", "you");
need(rm.code === 0, `remove gone: ${rm.all}`);
// a ghost that holds both words
need(p.run("add", "spook", "--title", "Seat ghost", "--why", "invoice words here", "--who", "me").code === 0, "add ghost");
// an unrelated subtree for --under
p.card("other");

let r = p.run("search");
check(r.code === 0, `search: ${r.all}`);
let out = r.out;
check(/\bseat\b.*We charge per seat/.test(out), `no line with id and title of "We charge per seat":\n${out}`);
check(/\binvnum2\b.*Invoice numbers are sequential/.test(out), `no line for the invoice numbers card:\n${out}`);
check(!/gone|Old seat plan/.test(out), `removed card listed:\n${out}`);
check(!/spook|Seat ghost/.test(out), `ghost listed:\n${out}`);
check(!/Seat limits/.test(out), `open card listed in the index of decided cards:\n${out}`);

r = p.run("search", "seat", "invoice");
check(r.code === 0, `search seat invoice: ${r.all}`);
out = r.out;
const rows = out.split("\n").filter(Boolean);
check(rows.some((l) => /^seat\s+decided\s+We charge per seat$/.test(l)), `"We charge per seat" row (id, status, title) missing:\n${out}`);
check(rows.some((l) => /^limits\s+open\s+Seat limits$/.test(l)), `open "Seat limits" row missing:\n${out}`);
check(rows.length === 2, `expected exactly 2 rows:\n${out}`);
check(!/invnum|gone|spook/.test(out), `a card with one term, a removed card or a ghost is listed:\n${out}`);

r = p.run("search", "SEAT", "--under", "invnum2");
check(r.code === 0, `search under: ${r.all}`);
check(!/We charge per seat/.test(r.out), `card outside the subtree listed:\n${r.out}`);
finish();
