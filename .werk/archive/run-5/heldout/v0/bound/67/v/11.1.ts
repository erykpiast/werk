import { card, decided, done, ok, project, run, show, werk } from "./lib-g4.ts";

const p = project();
decided(p, "s");
card(p, "s1", ["--parent", "s"]);
decided(p, "l", [{ to: "s", why: "L needs S." }]);
run(p, ["remove", "s", "--actor", "you"]);
ok(werk(p, ["show", "s"]).code !== 0 && werk(p, ["show", "s1"]).code !== 0, "S and S1 leave the map");
const removed = werk(p, ["removed"]).all;
ok(/^s /m.test(removed) && /\bs1\b/.test(removed), `removed lists S and S1:\n${removed}`);
const l = show(p, "l");
ok(/card l /.test(l), `L stays in the map:\n${l}`);
ok(!/depends_on -> s(?! \[held\])\b/.test(l), `the link from L to S is not live:\n${l}`);

run(p, ["restore", "s"]);
ok(/parent: what/.test(show(p, "s")), `S is back under its old parent:\n${show(p, "s")}`);
ok(/parent: s\b/.test(show(p, "s1")), `S1 is back under S:\n${show(p, "s1")}`);
ok(/depends_on -> s\b(?! \[held\])/.test(show(p, "l")), `the link from L to S is live again:\n${show(p, "l")}`);
const none = werk(p, ["removed"]).all;
ok(/nothing is removed/.test(none), `removed lists nothing:\n${none}`);
done();
