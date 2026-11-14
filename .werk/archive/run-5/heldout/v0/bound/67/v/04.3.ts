import { readFileSync } from "node:fs";
import { done, ok, project, run, werk } from "./lib.ts";

const p = project();
run(p, ["add", "abc", "--title", "ABC", "--why", "w"]);
run(p, ["accept", "abc", "--actor", "you"]);
const a = werk(p, ["show", "#abc"]);
const b = werk(p, ["show", "abc"]);
ok(a.code === 0 && /card abc /.test(a.out), `show #abc acts on abc: ${a.all}`);
ok(a.all === b.all && b.code === 0, "same result for abc and #abc");
run(p, ["add", "n1", "--title", "Fix #abc after review", "--why", "w", "--parent", "#abc"]);
run(p, ["add", "n2", "--title", "Plain", "--why", "w", "--parent", "abc"]);
const ev = readFileSync(p.log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const n1 = ev.find((e) => e.id === "n1");
const n2 = ev.find((e) => e.id === "n2");
ok(n1?.parent === "abc" && n2?.parent === "abc", `parent is abc for both forms: ${n1?.parent} ${n2?.parent}`);
ok(n1?.title === "Fix #abc after review", `title keeps hash: ${n1?.title}`);
ok(werk(p, ["show", "n1"]).out.includes("Fix #abc after review"), "show prints the title unchanged");
done();
