import { card, done, ok, project, run, show } from "./lib-g4.ts";

const p = project();
card(p, "g");
card(p, "s", ["--parent", "g"]);
card(p, "s1", ["--parent", "s"]);
card(p, "s2", ["--parent", "s"]);
const tree = [show(p, "g"), show(p, "s"), show(p, "s1"), show(p, "s2")].join("\n=====\n");
run(p, ["remove", "s", "--reparent", "--actor", "you"]);
ok(!show(p, "s").startsWith("card s"), "S leaves the map");
ok(/parent: g\b/.test(show(p, "s1")), `S1 sits under G:\n${show(p, "s1")}`);
ok(/parent: g\b/.test(show(p, "s2")), `S2 sits under G:\n${show(p, "s2")}`);
run(p, ["restore", "s"]);
ok(/parent: g\b/.test(show(p, "s")), `S is back under G:\n${show(p, "s")}`);
ok(/parent: s\b/.test(show(p, "s1")) && /parent: s\b/.test(show(p, "s2")), "S1 and S2 sit under S again");
const after = [show(p, "g"), show(p, "s"), show(p, "s1"), show(p, "s2")].join("\n=====\n");
ok(after === tree, `the map looks the same as before the removal:\n${tree}\n---\n${after}`);
done();
