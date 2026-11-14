import { check, finish } from "./lib.ts";
import { coverageProject, drop02, lineOf, makeIn, pureSource, testOf } from "./lib-A02.ts";
const d = coverageProject(
	{
		"src/a.ts": pureSource("a", 6, 4), "src/a.test.ts": testOf("a", true),
		"src/b.ts": pureSource("b", 5, 3), "src/b.test.ts": testOf("b", true),
	},
	["src/a.ts", "src/b.ts"],
);
const r = makeIn(d, "test-coverage");
check(r.code === 0, `exit code 0, got ${r.code}: ${r.out}`);
for (const f of ["src/a.ts", "src/b.ts"]) {
	const l = lineOf(r.out, f);
	const m = l && /(\d+(?:\.\d+)?)%/.exec(l);
	check(m, `a line for ${f} with its coverage: ${r.out}`);
	check(m && Number(m[1]) >= 90, `${f} line shows at least 90%: ${l}`);
}
drop02(d);
finish();
