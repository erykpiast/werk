import { readFileSync } from "node:fs";
import { card, done, ok, project, run, werk } from "./lib-g4.ts";

const p = project();
card(p, "p");
card(p, "c", ["--parent", "p"]);
card(p, "c1", ["--parent", "c"]);
const log = () => readFileSync(p.log, "utf8");
const before = log();
const top = werk(p, ["remove", "what", "--actor", "you"]);
ok(top.code !== 0 && /cannot be removed|top/.test(top.all), `removal of what is refused with the rule:\n${top.all}`);
ok(log() === before, "the map is unchanged");
run(p, ["remove", "p", "--actor", "you"]);
const r = werk(p, ["restore", "c"]);
ok(r.code !== 0 && /restore p/.test(r.all), `restore of C is refused and names P:\n${r.all}`);
ok(werk(p, ["show", "c"]).code !== 0 && werk(p, ["show", "c1"]).code !== 0, "C and C1 are still out");
run(p, ["restore", "p"]);
ok([werk(p, ["show", "p"]), werk(p, ["show", "c"]), werk(p, ["show", "c1"])].every((x) => x.code === 0), "P, C and C1 are back");
done();
