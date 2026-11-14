import { done, ok, project, run, show, werk, must } from "./r-lib.ts";
const p = project();
// A new card: child of the root `what`, a title and a body only.
run(p, ["add", "c", "--title", "We charge per seat", "--body", "Body", "--parent", "what"]);
const r = werk(p, ["status", "c", "decided"]);
ok(r.code === 1, "status exits 1: " + r.code);
const entries = [...r.all.matchAll(/^\s+(\w+) MISSING:.*\n\s+fix: (.*)$/gm)];
const facts = entries.map((m) => m[1]);
ok(facts.length === 4 && facts.join(",") === "who,basis,option,kill", "the refusal lists four facts in order who, basis, option, kill; got " + facts.join(",") + "\n" + r.all);
ok(entries.every((m) => m[2]!.includes("c")), "each fix shows the card id");
ok(!/decided\)?\]$/.test(show(p, "c").out.split("\n")[0]), "card still not decided");
// Run the printed fixes.
run(p, ["edit", "c", "--who", "you"]);
run(p, ["link", "c", "how", "--type", "depends_on", "--why", "the how card frames it"]);
run(p, ["add", "c:opt0", "--kind", "option", "--title", "Per usage", "--why_not", "unpredictable"]);
run(p, ["link", "c:opt0", "c", "--type", "alternative_to"]);
run(p, ["kill", "c", "--form", "revisit"]);
const r2 = werk(p, ["status", "c", "decided"]);
must(r2.code === 0, "second status exits 0: " + r2.all);
ok(/decided\)?\]$/.test(show(p, "c").out.split("\n")[0]), "show shows decided: " + show(p, "c").out);
done();
