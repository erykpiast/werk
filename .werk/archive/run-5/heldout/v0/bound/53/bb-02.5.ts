// 02.5: a type-only file passes; `make test` skips coverage.
import { all, check, coverProject, finish, fullTest, make, partTest, pure } from "./bb-A-lib.ts";

const files = {
	"src/bbcov/bbtypes.ts": "export type Shape = { a: number; b: string };\nexport interface Thing {\n\tid: string;\n}\n",
	"src/bbcov/bbpa.ts": pure("bbpa"),
	"src/bbcov/bbpa.test.ts": fullTest("bbpa"),
};
const d = coverProject(files, ["src/bbcov/bbtypes.ts", "src/bbcov/bbpa.ts"]);
let r = make(d, ["test-coverage"], undefined, 600000);
let t = all(r);
const lt = t.split("\n").find((l) => l.includes("bbtypes.ts")) ?? "";
check(/^ok\b/.test(lt.trim()) || /pass/i.test(lt), `line for the type-only file does not show a pass: ${lt || t}`);
check(r.code === 0, `make test-coverage exited ${r.code}: ${t}`);

// A project where one listed file is under 90%: `make test` passes and shows no coverage.
const d2 = coverProject(
	{
		"src/bbcov/bbpa.ts": pure("bbpa"),
		"src/bbcov/bbpa.test.ts": partTest("bbpa"),
	},
	["src/bbcov/bbpa.ts"],
);
// Keep only the test of the scratch file, so the run is short and not slowed by the load of other tests.
Bun.spawnSync(["sh", "-c", `find . -name '*.test.ts' -not -path './node_modules/*' -not -path './src/bbcov/*' -delete`], { cwd: d2 });
r = make(d2, ["test"], undefined, 600000);
t = all(r);
check(r.code === 0, `make test failed: ${t.slice(-800)}`);
check(/\bpass\b/.test(t), `make test shows no passing tests: ${t.slice(-300)}`);
check(!/bbpa\.ts\s*\|/.test(t) && !/% Funcs|% Lines/.test(t) && !/\d+(\.\d+)?%\s+src\/bbcov/.test(t) && !/FAIL\s+\d/.test(t), `make test shows coverage output: ${t.slice(-600)}`);
finish();
