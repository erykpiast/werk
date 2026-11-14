import { check, planTicket, project, werk } from "./w-lib.ts";

const d = project();
planTicket(d, "v0/02");
planTicket(d, "werk/02");
check(werk(d, ["ticket", "archive", "v0/02"]).code === 0, "archive v0/02");
check(werk(d, ["ticket", "archive", "werk/02"]).code === 0, "archive werk/02");
let r = werk(d, ["ticket", "restore", "02"]);
check(
	r.code !== 0 &&
		/more than one|fits \d+ archived|fits more than one/.test(r.out),
	"ambiguous refused: " + r.out,
);
check(
	/fits ([2-9]|\d\d+) archived tickets/.test(r.out),
	"message says the number fits more than one archived ticket: " + r.out,
);
const archivedPart = () => {
	const l = werk(d, ["ticket", "list"]).out.split("\n");
	return l.slice(l.findIndex((x) => /^archived/.test(x))).join("\n");
};
check(
	archivedPart().includes("v0/02") && archivedPart().includes("werk/02"),
	"both still archived: " + archivedPart(),
);
r = werk(d, ["ticket", "restore", "werk/02"]);
check(
	r.code === 0 && /werk\/02 is in ready/.test(r.out),
	"restore full id: " + r.out,
);
check(
	archivedPart().includes("v0/02") && !archivedPart().includes("werk/02"),
	"v0/02 still archived: " + archivedPart(),
);
