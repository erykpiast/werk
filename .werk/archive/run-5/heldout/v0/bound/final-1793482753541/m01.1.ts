import { check, clone, finish, run } from "./m01-lib";

const dir = clone();
const r = run(dir, ["make"]);
console.log(r.all);
check(r.code === 0, "make with no target exits 0");
const lines = r.out.split("\n").filter((l) => l.trim());
check(lines.length > 0 && lines.every((l) => /^\s+[a-z0-9-]+\s+\S/.test(l)), "every line is a target and a description");
for (const [t, w] of [["test", "unit tests"], ["test-coverage", "coverage"], ["typecheck", "typecheck"], ["lint", "lint"], ["e2e", "end to end"], ["check", "all checks"], ["fix", "fix"]])
	check(new RegExp(`^\\s+${t}\\s+\\S`, "m").test(r.out), `help lists ${w} (${t})`);
finish();
