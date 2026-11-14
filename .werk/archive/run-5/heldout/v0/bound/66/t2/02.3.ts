import { check, finish } from "./lib.ts";
import { coverageProject, drop02, lineOf, makeIn, pureSource, testOf } from "./lib-A02.ts";
const d = coverageProject(
	{
		"src/r.ts": pureSource("r", 6, 4), // its own test file src/r.test.ts is absent
		"src/b.ts": pureSource("b", 5, 3), "src/b.test.ts": testOf("b", true),
	},
	["src/r.ts", "src/b.ts"],
);
const r = makeIn(d, "test-coverage");
const l = lineOf(r.out, "src/r.ts");
check(l && /\b0\.0%/.test(l), `line for R shows 0% coverage: ${r.out}`);
check(l && l.includes("src/r.test.ts"), `line for R names the missing test file src/r.test.ts: ${l}`);
check(r.code !== 0, `exit code is non-zero, got ${r.code}`);
drop02(d);
finish();
