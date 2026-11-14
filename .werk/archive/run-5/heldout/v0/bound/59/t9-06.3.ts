import { done, ok, project, run, werk } from "./t9-lib.ts";
import { ghost, real, show } from "./t9-libB.ts";

const p = project();
real(p, "y");
ghost(p, "g", "what"); // X is the decided top card what
const r = werk(p, ["link", "g", "y", "--type", "depends_on", "--why", "G takes the seat count that Y defines."]);
ok(r.code === 0 && /held/.test(r.out), `the link prints as held: ${r.all}`);
let s = show(p, "g");
ok(/depends_on -> y \[held\]/.test(s) && s.includes("G takes the seat count that Y defines."), `g lists the held link with its reason:\n${s}`);
run(p, ["accept", "g", "--actor", "you"]);
s = show(p, "g");
ok(/depends_on -> y/.test(s) && !/depends_on -> y \[held\]/.test(s), `after accept the link has no held mark:\n${s}`);
run(p, ["add", "o", "--kind", "option", "--title", "O", "--why_not", "slow"]);
const bad = werk(p, ["link", "o", "what", "--type", "refines"]);
ok(bad.code === 1 && /exactly one link, alternative_to/.test(bad.all), `option refines refused: ${bad.code} ${bad.all}`);
const good = werk(p, ["link", "o", "what", "--type", "alternative_to"]);
ok(good.code === 0, `option alternative_to accepted: ${good.all}`);
ok(/alternative_to <- o/.test(show(p, "what")), `what lists o under its alternatives:\n${show(p, "what")}`);
done();
