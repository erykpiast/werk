import { done, ok, planned, project, seedBoard, section, werk } from "./lib-g5.ts";
const p = project();
seedBoard(p, [planned("v0/02"), planned("werk/02")]);
for (const id of ["v0/02", "werk/02"]) ok(werk(p, ["ticket", "archive", id]).code === 0, "archive " + id);
const archived = (l: string) => {
	const x = l.split("\n");
	const at = x.findIndex((y) => y.startsWith("archived ("));
	return at === -1 ? [] : x.slice(at + 1).filter((y) => y.startsWith("  "));
};
let r = werk(p, ["ticket", "restore", "02"]);
ok(r.code !== 0 && /more than one|fits 2/.test(r.all), "restore 02 refused, number fits more than one: " + r.code + " " + r.all);
ok(archived(werk(p, ["ticket", "list"]).out).length === 2, "both tickets still archived");
r = werk(p, ["ticket", "restore", "werk/02"]);
ok(r.code === 0 && /werk\/02 is in ready/.test(r.out), "one line says werk/02 is in ready: " + r.all);
const l = werk(p, ["ticket", "list"]).out;
const a = archived(l);
ok(a.length === 1 && a[0].includes("v0/02"), "v0/02 still archived: " + l);
done();
