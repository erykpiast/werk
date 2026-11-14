import { done, ok, planned, project, seedBoard, section, werk } from "./q-lib.ts";
const p = project();
seedBoard(p, [planned("v0/02"), planned("werk/02")]);
for (const id of ["v0/02", "werk/02"]) {
	const r = werk(p, ["ticket", "archive", id]);
	ok(r.code === 0, "archive " + id + ": " + r.all);
}
const archived = (l: string) => { const x = l.split("\n"); const at = x.findIndex((y) => y.startsWith("archived (")); return x.slice(at + 1).filter((y) => y.startsWith("  ")); };
let r = werk(p, ["ticket", "restore", "02"]);
ok(r.code !== 0 && /fits 2|more than one/.test(r.all), "restore 02 refused, number fits more than one: " + r.code + " " + r.all);
let a = archived(werk(p, ["ticket", "list"]).out);
ok(a.length === 2, "both tickets still archived: " + a.join("|"));
r = werk(p, ["ticket", "restore", "werk/02"]);
ok(r.code === 0 && /werk\/02 is in ready/.test(r.out), "one line says werk/02 is in ready: " + r.all);
const l = werk(p, ["ticket", "list"]).out;
a = archived(l);
ok(a.length === 1 && a[0].includes("v0/02"), "v0/02 still archived: " + l);
ok(section(l, "ready").some((x) => x.includes("werk/02")), "werk/02 in ready");
done();
