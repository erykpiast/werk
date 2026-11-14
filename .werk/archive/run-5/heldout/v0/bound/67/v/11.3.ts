import { decided, done, ok, project, run, show, werk } from "./lib-g4.ts";

const p = project();
decided(p, "l");
run(p, ["remove", "l"]);
ok(/pending/i.test(show(p, "l")), `L shows a pending removal:\n${show(p, "l")}`);
ok(!/^l /m.test(werk(p, ["removed"]).all), `removed does not list L:\n${werk(p, ["removed"]).all}`);
run(p, ["discard", "l", "--actor", "you"]);
const d = show(p, "l");
ok(/card l/.test(d) && !/pending/i.test(d), `L stays with no pending change:\n${d}`);
run(p, ["remove", "l"]);
run(p, ["accept", "l", "--actor", "you"]);
ok(werk(p, ["show", "l"]).code !== 0, "L leaves the map");
ok(/^l /m.test(werk(p, ["removed"]).all), `removed lists L:\n${werk(p, ["removed"]).all}`);
run(p, ["restore", "l"]);
const r = show(p, "l");
ok(/card l/.test(r) && !/pending/i.test(r), `L is back with no pending change:\n${r}`);
done();
