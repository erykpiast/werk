import { check, finish, need, project } from "./w-lib.ts";

const p = project();
const W = (...a: string[]) => p.werk(...a);
const ok = (r: { code: number; all: string }, m: string) => need(r.code === 0, `${m}: ${r.all}`);
// The decide check lets a card be decided only under a decided parent, so "pricing" is decided here.
p.decided("pricing");
// First child: who decides you, with an unchallenged waiver and a written reason.
ok(W("add", "first", "--title", "First", "--parent", "pricing", "--who", "you"), "add first");
ok(W("accept", "first", "--actor", "you"), "accept first");
ok(W("edit", "first", "--unchallenged", "Nobody argued against it"), "waiver on first");
ok(W("kill", "first", "--form", "revisit"), "kill first");
ok(W("status", "first", "decided"), "decide first");
// Second child: who decides me, no option.
p.decided("second", [], ["--parent", "pricing"]);
const line = (t: string) => t.split("\n").find((l) => l.startsWith("rollup:")) ?? "";
const a = line(p.show("pricing"));
check(/; 1 unchallenged$/.test(a), `the rollup line shows an unchallenged count of 1: ${a}`);
check(/^rollup: 3 cards, 3 decided;/.test(a), `the unchallenged count is not part of the status counts: ${a}`);
// A decided card is frozen: the change is staged with a proposal and the person accepts it.
ok(W("propose", "second", "--who", "you", "--unchallenged", "Nobody argued against it either", "--sentence", "second is decided by you"), "propose who you with the waiver");
ok(W("accept", "second", "--actor", "you"), "accept the change");
const b = line(p.show("pricing"));
check(/; 2 unchallenged$/.test(b), `the rollup line shows an unchallenged count of 2: ${b}`);
finish();
