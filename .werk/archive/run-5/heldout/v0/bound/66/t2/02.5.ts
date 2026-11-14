import { check, finish } from "./lib.ts";
import { coverageProject, drop02, lineOf, makeIn, pureSource, testOf } from "./lib-A02.ts";
const types = "export type T = { a: number };\nexport interface U {\n\tb: string;\n}\n";
const d = coverageProject(
	{ "src/t.ts": types, "src/a.ts": pureSource("a", 6, 4), "src/a.test.ts": testOf("a", true) },
	["src/t.ts", "src/a.ts"],
);
const r = makeIn(d, "test-coverage");
const t = lineOf(r.out, "src/t.ts");
check(t && /^ok/.test(t), `line for the type-only file shows that it passes: ${r.out}`);
check(r.code === 0, `exit code 0, got ${r.code}: ${r.out}`);
drop02(d);

// A project where one listed file is under 90%: make test runs the tests, shows no coverage.
const d2 = coverageProject(
	{ "src/t.ts": types, "src/a.ts": pureSource("a", 6, 4), "src/a.test.ts": testOf("a", false) },
	["src/t.ts", "src/a.ts"],
);
const c = makeIn(d2, "test-coverage");
check(c.code !== 0, "setup: coverage fails on this project");
const m = makeIn(d2, "test");
check(m.code === 0, `make test passes (exit ${m.code}): ${m.out}`);
check(/\(pass\)|\b1 pass\b|pass/.test(m.out), `make test ran the tests: ${m.out}`);
check(!/%\s+src\//.test(m.out) && !/^FAIL/m.test(m.out) && !/coverage/i.test(m.out.replace(/bun run test/g, "")), `no coverage line or failure in make test: ${m.out}`);
drop02(d2);
finish();
