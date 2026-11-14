import { done, ghost, ok, project, real, show, werk } from "./lib-g3.ts";
const p = project();
ghost(p, "g", "what");
real(p, "pp", "what", ["--status", "open"]);
// D is the decided card `how`.
let r = werk(p, ["retitle", "g", "New title"]);
ok(r.code !== 0 && /discard/.test(r.all) && /propose it again/.test(r.all), `retitle ghost: ${r.code} ${r.all}`);
r = werk(p, ["retitle", "how", "New title"]);
ok(r.code !== 0 && /propos/i.test(r.all), `retitle decided names the proposal operation: ${r.code} ${r.all}`);
r = werk(p, ["retitle", "pp", "Seats are counted each month"]);
ok(r.code === 0 && show(p, "pp").out.includes("Seats are counted each month"), `retitle open: ${r.all}`);
r = werk(p, ["edit", "pp", "--body", "A new body", "--who", "you"]);
ok(r.code !== 0 && /one call writes one event/.test(r.all), `body and who refused: ${r.code} ${r.all}`);
ok(show(p, "pp").out.includes("Body of pp") && !show(p, "pp").out.includes("A new body"), "body changed after refused edit");
r = werk(p, ["edit", "pp", "--body", "A new body"]);
ok(r.code === 0 && show(p, "pp").out.includes("A new body"), `edit body only: ${r.all}`);
done();
