import { check, finish, need, project } from "./bb-E-lib.ts";

const p = project();
p.decided("Pricing");
// first child: who you, unchallenged waiver with a written reason
p.card("First", ["--parent", "Pricing", "--who", "you"]);
need(p.run("edit", "First", "--unchallenged", "no real alternative exists").code === 0, "waiver on First");
need(p.run("kill", "First", "--form", "revisit").code === 0, "kill First");
let r = p.run("status", "First", "decided");
need(r.code === 0, `decide First: ${r.all}`);
// second child: who me, no option
p.decided("Second", ["--parent", "Pricing", "--who", "me"]);

const rollup = (id: string) => p.run("show", id).out.split("\n").find((l) => l.startsWith("rollup:")) ?? "";
let line = rollup("Pricing");
check(/; 1 unchallenged\b/.test(line), `want an unchallenged count of 1: ${line}`);
const sum = (l: string) => [...l.matchAll(/(\d+) (open|proto|decided|postponed)\b/g)].reduce((a, m) => a + Number(m[1]), 0);
check(/\b3 cards\b/.test(line) && sum(line) === 3, `status counts do not sum to the 3 cards (unchallenged must not be in the sum): ${line}`);

// a decided card is frozen: the change is staged with a proposal and the person accepts it
r = p.run("propose", "Second", "--who", "you", "--unchallenged", "no real alternative either");
need(r.code === 0, `propose who you with the waiver on Second: ${r.all}`);
r = p.run("accept", "Second", "--actor", "you");
check(r.code === 0, `accept the change of Second: ${r.all}`);
line = rollup("Pricing");
check(/; 2 unchallenged\b/.test(line), `want an unchallenged count of 2: ${line}`);
check(sum(line) === 3, `status counts changed after the edit: ${line}`);
finish();
