import { addVerb, baseProject, check, cleanup, copyOfCheckout, finish, logOf, run } from "./bb-B-lib.ts";
const co = copyOfCheckout(null);
const proj = baseProject();
addVerb(co, "probe.ts", `registerVerb({
	name: "probe", summary: "Records what it got",
	positionals: [{ name: "id", kind: "id" }],
	flags: { parent: { kind: "id" }, title: { kind: "text" } },
	run(call) {
		appendFileSync(call.map, JSON.stringify({ probe: call.positionals[0], parent: call.flags.parent ?? null, title: call.flags.title ?? null }) + "\\n");
		return 0;
	},
});`);
const last = () => JSON.parse(logOf(proj).trim().split("\n").pop() as string);
let r = run(co, proj, ["probe", "#abc"]);
check(r.code === 0 && last().probe === "abc", `#abc: ${r.all} ${JSON.stringify(last())}`);
const first = last();
r = run(co, proj, ["probe", "abc"]);
check(r.code === 0 && JSON.stringify(last()) === JSON.stringify(first), `abc same: ${r.all} ${JSON.stringify(last())}`);
r = run(co, proj, ["probe", "x", "--parent", "#abc"]);
check(last().parent === "abc", `parent #abc: ${JSON.stringify(last())}`);
r = run(co, proj, ["probe", "x", "--parent", "abc"]);
check(last().parent === "abc", `parent abc: ${JSON.stringify(last())}`);
r = run(co, proj, ["probe", "x", "--title", "Fix #abc after review"]);
check(last().title === "Fix #abc after review", `title kept: ${JSON.stringify(last())}`);
r = run(co, proj, ["probe", "x", "--title", "#abc"]);
check(last().title === "#abc", `title with leading hash kept: ${JSON.stringify(last())}`);
cleanup(co, proj + "/..");
finish();
