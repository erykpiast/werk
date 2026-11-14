import { done, ok, project, real, ghost, run, werk, show } from "./q-lib.ts";
const p = project();
ghost(p, "g", "what");
real(p, "pp", "what", ["--status", "open"]);
// D is the decided top card how.
let r = werk(p, ["retitle", "g", "New title"]);
ok(r.code === 1 && /discard/.test(r.all) && /propose it again/.test(r.all), "retitle ghost refused with discard and propose again: " + r.code + " " + r.all);
r = werk(p, ["retitle", "how", "New title"]);
ok(r.code === 1 && /propos/i.test(r.all), "retitle decided refused and names the proposal operation: " + r.code + " " + r.all);
r = werk(p, ["retitle", "pp", "Seats are counted each month"]);
ok(r.code === 0 && show(p, "pp").out.includes("Seats are counted each month"), "retitle open card works: " + r.all);
r = werk(p, ["edit", "pp", "--body", "A new body", "--who", "you"]);
ok(r.code === 1 && /one call writes one event/.test(r.all), "body and who together refused: " + r.code + " " + r.all);
ok(show(p, "pp").out.includes("Body of pp") && !show(p, "pp").out.includes("A new body"), "body changed after a refused edit");
r = werk(p, ["edit", "pp", "--body", "A new body"]);
ok(r.code === 0 && show(p, "pp").out.includes("A new body"), "edit with only a body works: " + r.all);
done();
