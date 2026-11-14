import { check, finish, must, project, realCard } from "./lib-B.ts";

const p = project();
realCard(p, "a", ["--parent", "what"]);
realCard(p, "a1", ["--parent", "a"]);
realCard(p, "b1", ["--parent", "what"]);
must(p, "link", "a1", "b1", "--type", "depends_on", "--why", "A1 needs B1.");
check(p.show("a1").includes("depends_on -> b1"), "depends_on exists before the move");
const r = p.werk("move", "a1", "--parent", "b1");
check(r.code === 0, `move succeeds: ${r.out}${r.err}`);
const s = p.show("a1");
check(/parent: b1/.test(s), `A1 sits under B1: ${s}`);
check(!s.includes("depends_on"), `no depends_on link to B1: ${s}`);
finish();
