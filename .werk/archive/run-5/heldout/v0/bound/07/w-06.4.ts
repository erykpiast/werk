import { accept, add, check, must, project, show, werk } from "./w-lib.ts";
const d = project();
add(d, "g"); add(d, "p"); accept(d, "p");
// D is the decided top card how.
let r = werk(d, ["retitle", "g", "New title"]);
check(r.code !== 0 && /discard it and propose it again/.test(r.out), "ghost retitle refused: " + r.out);
r = werk(d, ["retitle", "how", "New title"]);
check(r.code !== 0 && /proposal/.test(r.out), "decided retitle refused naming proposal: " + r.out);
must(d, ["retitle", "p", "Seats are counted each month"]);
check(show(d, "p").includes("Seats are counted each month"), "new title shown");
r = werk(d, ["edit", "p", "--body", "New body", "--who", "you"]);
check(r.code !== 0 && /one call writes one event/.test(r.out), "mixed edit refused: " + r.out);
check(show(d, "p").includes("Body of p"), "old body still shown");
must(d, ["edit", "p", "--body", "New body"]);
check(show(d, "p").includes("New body"), "new body shown");
