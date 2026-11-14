import { addVerb, cliCopy, runCli } from "./t9-lib04.ts";
import { done, ok, project } from "./t9-lib.ts";
import { join } from "node:path";
import { readFileSync, rmSync } from "node:fs";

const d = cliCopy();
const p = project();
const out = join(p.dir, "calls.txt");
addVerb(d, "act.ts", `registerVerb({
	name: "act", summary: "Act",
	positionals: [{ name: "id", kind: "id" }],
	flags: { parent: { kind: "id" }, title: { kind: "text" } },
	run: (call) => { appendFileSync(${JSON.stringify(out)}, JSON.stringify([call.positionals[0], call.flags.parent ?? null, call.flags.title ?? null]) + "\\n"); return 0; },
});`);
const last = () => JSON.parse(readFileSync(out, "utf8").trim().split("\n").pop() as string);
runCli(d, p.dir, ["act", "#abc"]);
const a = last();
runCli(d, p.dir, ["act", "abc"]);
const b = last();
ok(a[0] === "abc" && b[0] === "abc", `id acts on card abc with or without hash: ${a} / ${b}`);
runCli(d, p.dir, ["act", "abc", "--parent", "#abc"]);
ok(last()[1] === "abc", `parent flag with hash is abc: ${last()}`);
runCli(d, p.dir, ["act", "abc", "--parent", "abc"]);
ok(last()[1] === "abc", "parent flag without hash is abc");
runCli(d, p.dir, ["act", "abc", "--title", "Fix #abc after review"]);
ok(last()[2] === "Fix #abc after review", `title keeps hash: ${last()}`);
done();
