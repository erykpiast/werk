import { check, must, plan, project, werk } from "./w-lib.ts";

const p = project();
plan(p, [{ id: "v0/01", column: "ready" }]);
const r = werk(p, ["ticket", "move", "v0/01", "done", "--reason", "finished"]);
check(r.code === 1 || r.code === 2, "exit 1 or 2, got " + r.code + r.out);
check(
	/not allowed|refused|only|cannot|no move|column is blocked or ready/i.test(
		r.out,
	),
	"message that the move is not allowed: " + r.out,
);
const l = must(p, ["ticket", "list"]);
const lines = l.split("\n");
const ri = lines.findIndex((x) => /^ready/.test(x));
check(
	lines.findIndex((x) => x.includes("v0/01")) > ri &&
		lines.findIndex((x) => /^building/.test(x)) >
			lines.findIndex((x) => x.includes("v0/01")),
	"still ready: " + l,
);
check(!/set aside/i.test(l), "set-aside line shown: " + l);
