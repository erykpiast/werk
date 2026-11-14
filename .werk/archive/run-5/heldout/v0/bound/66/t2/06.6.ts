import { check, finish, must, project, realCard } from "./lib-B.ts";

const p = project();
realCard(p, "a", ["--parent", "what"]);
realCard(p, "a1", ["--parent", "a"]);
realCard(p, "b1", ["--parent", "how"]);
must(p, "link", "a1", "b1", "--type", "depends_on", "--why", "A1 needs B1.");
check(p.show("a1").includes("depends_on -> b1"), "link exists before");
must(p, "unlink", "a1", "b1", "--type", "depends_on");
const s = p.show("a1");
check(!/\bb1\b/.test(s.replace(/^.*$/m, "")) && !s.includes("depends_on"), `show A1 lists no link to B1: ${s}`);
const ev = p.map().split("\n").filter(Boolean).map((l) => JSON.parse(l));
check(ev.some((e) => e.type === "linked" && e.from === "a1" && e.to === "b1"), "the log still holds the earlier linked event");
finish();
