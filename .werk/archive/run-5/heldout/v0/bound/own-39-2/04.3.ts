import { check, cli, project, verb, werk } from "./lib04.ts";
const d = cli();
verb(d, "put.ts", `registerVerb({
	name: "put", summary: "Put", positionals: [{ name: "id", kind: "id" }],
	flags: { parent: { kind: "id", required: true }, title: { kind: "text", required: true } },
	run(call) { console.log("GOT " + JSON.stringify({ id: call.positionals[0], parent: call.flags.parent, title: call.flags.title })); return 0; },
});`);
const p = project('{"id":"abc"}\n');
const got = (args: string[]) => {
	const r = werk(d, p, ["put", ...args]);
	check(r.code === 0, "exit 0: " + r.out);
	const m = /GOT (.*)/.exec(r.out);
	check(!!m, "no result: " + r.out);
	return JSON.parse((m as RegExpExecArray)[1] as string);
};
const a = got(["#abc", "--parent", "#abc", "--title", "t"]);
const b = got(["abc", "--parent", "abc", "--title", "t"]);
check(a.id === "abc" && a.parent === "abc", "hash stripped: " + JSON.stringify(a));
check(JSON.stringify(a) === JSON.stringify(b), "same result with and without hash");
const c = got(["abc", "--parent", "abc", "--title", "Fix #abc after review"]);
check(c.title === "Fix #abc after review", "title kept: " + c.title);
const e = got(["abc", "--parent=#abc", "--title=#abc"]);
check(e.parent === "abc" && e.title === "#abc", "equals form: " + JSON.stringify(e));
