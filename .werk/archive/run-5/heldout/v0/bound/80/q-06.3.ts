import { done, ok, project, real, ghost, run, werk, show } from "./q-lib.ts";
const p = project();
// X is the decided top card what; Y is a real card.
real(p, "y");
ghost(p, "g", "what");
const r = werk(p, ["link", "g", "y", "--type", "depends_on", "--why", "G takes the seat count that Y defines."]);
ok(r.code === 0 && /held/.test(r.out), "link on a ghost prints held: " + r.all);
let s = show(p, "g").out;
ok(/depends_on -> y \[held\]/.test(s) && s.includes("G takes the seat count that Y defines."), "show g lists the held link with its reason: " + s);
run(p, ["accept", "g", "--actor", "you"]);
s = show(p, "g").out;
ok(/depends_on -> y/.test(s) && !/\[held\]/.test(s), "after accept the link has no held mark: " + s);
run(p, ["add", "o", "--kind", "option", "--title", "O", "--why_not", "slow"]);
let r2 = werk(p, ["link", "o", "what", "--type", "refines"]);
ok(r2.code === 1 && /exactly one link, alternative_to/.test(r2.all), "option refines refused: " + r2.code + " " + r2.all);
r2 = werk(p, ["link", "o", "what", "--type", "alternative_to"]);
ok(r2.code === 0, "option alternative_to accepted: " + r2.all);
ok(/alternative_to <- o/.test(show(p, "what").out), "what lists o as an alternative: " + show(p, "what").out);
done();
