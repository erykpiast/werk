import { decided, done, ok, project, run, show } from "./lib-g4.ts";

const p = project();
decided(p, "pricing");
run(p, ["add", "first", "--title", "First", "--parent", "pricing", "--who", "you"]);
run(p, ["accept", "first", "--actor", "you"]);
run(p, ["edit", "first", "--unchallenged", "Nobody argued against it"]);
run(p, ["kill", "first", "--form", "revisit"]);
run(p, ["status", "first", "decided"]);
decided(p, "second", [], ["--parent", "pricing"]);
const line = (t: string) => t.split("\n").find((l) => l.startsWith("rollup:")) ?? "";
const a = line(show(p, "pricing"));
ok(/; 1 unchallenged$/.test(a), `unchallenged count is 1: ${a}`);
ok(/^rollup: 3 cards, 3 decided;/.test(a), `unchallenged is not part of the status counts: ${a}`);
run(p, ["propose", "second", "--who", "you", "--unchallenged", "Nobody argued either", "--sentence", "second is decided by you"]);
run(p, ["accept", "second", "--actor", "you"]);
const b = line(show(p, "pricing"));
ok(/; 2 unchallenged$/.test(b), `unchallenged count is 2: ${b}`);
done();
