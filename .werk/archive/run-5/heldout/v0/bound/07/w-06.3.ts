import { accept, add, check, must, project, show, werk } from "./w-lib.ts";
const d = project();
// X is a decided real card: the top card what is the one decided card a fresh map has.
add(d, "y"); accept(d, "y");
add(d, "g", [], "what");
const why = "G takes the seat count that Y defines.";
const r = werk(d, ["link", "g", "y", "--type", "depends_on", "--why", why]);
check(r.code === 0 && /held/.test(r.out), "link printed as held: " + r.out);
let s = show(d, "g");
check(s.includes("depends_on -> y [held]") && s.includes(why), "show G held: " + s);
accept(d, "g");
s = show(d, "g");
check(s.includes("depends_on -> y") && !s.includes("[held]"), "no held mark: " + s);
add(d, "o", ["--kind", "option"]);
const r2 = werk(d, ["link", "o", "what", "--type", "refines"]);
check(r2.code !== 0 && /exactly one link, alternative_to/.test(r2.out), "option refines refused: " + r2.out);
must(d, ["link", "o", "what", "--type", "alternative_to"]);
const sx = show(d, "what");
check(/alternative_to <- o/.test(sx), "X lists O under alternatives: " + sx);
