import { done, ok, project } from "./lib.ts";
import { copyWithVerbs, werkIn } from "./lib-g2.ts";

const note = (flag: string) => `import { registerVerb } from "../registry.ts";
registerVerb({ name: "note", summary: "A note verb", flags: { ${flag}: { kind: "text" } }, run: () => 0 });
`;
const app = copyWithVerbs({ "note.ts": note("text") });
const p = project();
const lines = (o: string) => o.split("\n");
const usage = (o: string, name: string) => lines(o).filter((l) => l.startsWith(`werk ${name} `) || l === `werk ${name}`);

const a = werkIn(app, p, []);
ok(a.code === 0, `no verb exits 0: ${a.all}`);
ok(usage(a.out, "show").length === 1 && usage(a.out, "note").length === 1, `list has show and note: ${a.out}`);
ok(usage(a.out, "note")[0]?.includes("--text"), "note shows its flag --text");
ok(/\[--actor/.test(usage(a.out, "show")[0] ?? ""), "show shows its flags");
const h = werkIn(app, p, ["--help"]);
ok(h.code === 0 && h.out === a.out, "help flag shows the same list");

// a new verb module, no other file changes
const app2 = copyWithVerbs({
	"note.ts": note("text"),
	"tally.ts": `import { registerVerb } from "../registry.ts";
registerVerb({ name: "tally", summary: "A tally verb", flags: { count: { kind: "text" } }, run: () => 0 });
`,
});
const b = werkIn(app2, p, []);
ok(usage(b.out, "tally").length === 1 && usage(b.out, "tally")[0]?.includes("--count"), `list shows tally with its flag: ${b.out}`);

// a second module registers note again with another flag
const app3 = copyWithVerbs({ "note.ts": note("text"), "zz-note-again.ts": note("level") });
const c = werkIn(app3, p, []);
const notes = usage(c.out, "note");
ok(notes.length === 1, `note is listed once: ${notes.length}`);
ok(notes[0]?.includes("--level") && !notes[0]?.includes("--text"), `note has the second flag: ${notes[0]}`);
done();
