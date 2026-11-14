import { card, done, ok, project, run, show, werk } from "./lib-g4.ts";

const p = project();
card(p, "q", ["--who", "you"]);
run(p, ["add", "o", "--kind", "option", "--title", "Option O", "--why_not", "Too slow."]);
run(p, ["accept", "o", "--actor", "you"]);
run(p, ["link", "o", "q", "--type", "alternative_to"]);
run(p, ["kill", "q", "--form", "revisit"]);
run(p, ["status", "q", "decided"]);

const un = werk(p, ["unlink", "o", "q", "--type", "alternative_to"]);
ok(un.code !== 0 && /no option/.test(un.all), `unlinking O is refused, Q would have no option (exit ${un.code}):\n${un.all}`);
const rm = werk(p, ["remove", "o", "--actor", "you"]);
ok(rm.code !== 0 && /no option/.test(rm.all), `removing O is refused, Q would have no option (exit ${rm.code}):\n${rm.all}`);
ok(/alternative_to <- o/.test(show(p, "q")), `Q still has O:\n${show(p, "q")}`);

// The top card `how` is decided at init and has no kill criterion.
const r0 = show(p, "how");
ok(/\[decided\]/.test(r0) && !/kill criteria/.test(r0), `how is decided with no kill criterion:\n${r0}`);
const title = "A new title for how";
run(p, ["propose", "how", "--title", title]);
const acc = werk(p, ["accept", "how", "--actor", "you"]);
ok(acc.code !== 0 && /kill/i.test(acc.all), `accept is refused and names the kill criterion (exit ${acc.code}):\n${acc.all}`);
const after = show(p, "how");
ok(after.includes("How we build it") && !after.includes(title), `R keeps its old title:\n${after}`);
ok(/\[decided\]/.test(after), `R stays decided:\n${after}`);
done();
