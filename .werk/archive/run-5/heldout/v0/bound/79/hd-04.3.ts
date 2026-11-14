import { addVerb, copyOfCheckout, logOf, project, run } from "./hd-lib-C.ts";
import { check, finish, need } from "./hd-lib.ts";
const co = copyOfCheckout();
const p = project(co);
need(run(co, p, ["add", "abc", "--title", "T abc"]).code === 0, "add abc");
need(run(co, p, ["accept", "abc", "--actor", "you"]).code === 0, "accept abc");
addVerb(co, "put.ts", `import { readMap } from "../../map/log-file.ts";
registerVerb({
	name: "put", summary: "Put", positionals: [{ name: "id", kind: "id" }],
	flags: { parent: { kind: "id", required: true }, title: { kind: "text", required: true } },
	run(call) {
		const map = readMap(call.map);
		const id = call.positionals[0];
		const parent = call.flags.parent;
		console.log("GOT " + JSON.stringify({ id, parent, title: call.flags.title, idCard: map.nodes.has(id), parentCard: map.nodes.has(parent) }));
		return 0;
	},
});`);
const got = (args: string[]) => {
	const r = run(co, p, ["put", ...args]);
	check(r.code === 0, "exit 0: " + r.all);
	const m = /GOT (.*)/.exec(r.out);
	need(!!m, "no result: " + r.all);
	return JSON.parse((m as RegExpExecArray)[1] as string);
};
const a = got(["#abc", "--parent", "#abc", "--title", "t"]);
check(a.id === "abc" && a.idCard, "verb acts on card abc: " + JSON.stringify(a));
const b = got(["abc", "--parent", "abc", "--title", "t"]);
check(JSON.stringify(a) === JSON.stringify(b), "same result with and without hash: " + JSON.stringify([a, b]));
check(a.parent === "abc" && a.parentCard && b.parent === "abc", "parent taken as abc: " + JSON.stringify(a));
const c = got(["abc", "--parent", "abc", "--title", "Fix #abc after review"]);
check(c.title === "Fix #abc after review", "title kept: " + c.title);
// the stored title: the real add verb with a hash in the title
const before = logOf(p);
need(run(co, p, ["add", "#n1", "--title", "Fix #abc after review", "--parent", "#abc"]).code === 0, "add n1");
const added = logOf(p).slice(before.length);
check(added.includes('"id":"n1"') && added.includes('"parent":"abc"') && added.includes('"title":"Fix #abc after review"'), "stored title keeps hash, id and parent lose it: " + added);
finish();
