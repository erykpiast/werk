import { addVerb, baseProject, check, cleanup, copyOfCheckout, finish, run } from "./bb-B-lib.ts";
const co = copyOfCheckout(["show.ts"]);
const proj = baseProject();
addVerb(co, "note.ts", `registerVerb({ name: "note", summary: "Add a note", positionals: [{ name: "id", kind: "id" }], flags: { text: { kind: "text" } }, run: () => 0 });`);
const flagsOf = (out: string, verb: string) => out.split("\n").find((l) => l.includes(`werk ${verb} `)) ?? "";
const count = (out: string, verb: string) => out.split("\n").filter((l) => l.includes(`werk ${verb} `) || l.includes(`werk ${verb}`) && /^werk /.test(l.trim())).length;

const a = run(co, proj, []);
check(a.code === 0, `no verb exit 0: ${a.code} ${a.all}`);
check(flagsOf(a.out, "show") !== "" && flagsOf(a.out, "note").includes("--text"), `show and note with flags: ${a.out}`);
const b = run(co, proj, ["--help"]);
check(b.code === 0 && b.out === a.out, `help flag gives the same list: ${b.all}`);

addVerb(co, "tally.ts", `registerVerb({ name: "tally", summary: "Count", flags: { by: { kind: "text" }, all: { kind: "bool" } }, run: () => 0 });`);
const c = run(co, proj, []);
const t = flagsOf(c.out, "tally");
check(c.code === 0 && t.includes("--by") && t.includes("--all"), `tally listed with flags: ${c.out}`);

addVerb(co, "zz-note2.ts", `registerVerb({ name: "note", summary: "Second note", flags: { other: { kind: "text" } }, run: () => 0 });`);
const d = run(co, proj, []);
const noteLines = d.out.split("\n").filter((l) => /^werk note\b/.test(l.trim()));
check(noteLines.length === 1, `note listed once: ${d.out}`);
check(noteLines[0]?.includes("--other") && !noteLines[0]?.includes("--text"), `note has flag of second registration: ${d.out}`);
cleanup(co, proj + "/..");
finish();
