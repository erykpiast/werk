import { board, check, finish, planned, project, sections } from "./lib-G.ts";
const p = project();
p.seedBoard(planned("v0/02"), planned("werk/02"));
for (const id of ["v0/02", "werk/02"]) {
	const a = p.werk("ticket", "archive", id);
	check(a.code === 0, "archive " + id + ": " + a.out + a.err);
}
let r = p.werk("ticket", "restore", "02");
check(r.code !== 0 && /more than one|ambiguous|fits/i.test(r.err + r.out), "ambiguous refused with the number message: " + r.code + r.out + r.err);
let s = sections(board(p).out);
check((s.archived ?? []).length === 2, "both archived: " + JSON.stringify(s));
r = p.werk("ticket", "restore", "werk/02");
check(r.code === 0 && r.out.trim().split("\n").length === 1 && /werk\/02 is in ready/.test(r.out), "restore line: " + r.out + r.err);
s = sections(board(p).out);
check((s.archived ?? []).some((x) => x.includes("v0/02")) && (s.archived ?? []).length === 1, "v0/02 still archived: " + JSON.stringify(s));
finish();
