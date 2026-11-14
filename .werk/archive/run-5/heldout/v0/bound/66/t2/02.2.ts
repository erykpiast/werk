import { check, finish } from "./lib.ts";
import { coverageProject, drop02, lineOf, makeIn, pureSource, testOf } from "./lib-A02.ts";
const d = coverageProject(
	{
		"src/a.ts": pureSource("a", 6, 4), "src/a.test.ts": testOf("a", false), // 60.0%
		"src/b.ts": pureSource("b", 5, 3), "src/b.test.ts": testOf("b", true), // 100%
	},
	["src/a.ts", "src/b.ts"],
);
const r = makeIn(d, "test-coverage");
const a = lineOf(r.out, "src/a.ts");
check(a && /\b60\.0%/.test(a), `line for src/a.ts shows 60% coverage: ${r.out}`);
const b = lineOf(r.out, "src/b.ts");
check(b && /\b100\.0%/.test(b), `line for src/b.ts still shows its own coverage (100%): ${r.out}`);
check(r.code !== 0, `exit code is non-zero, got ${r.code}`);
drop02(d);
finish();
