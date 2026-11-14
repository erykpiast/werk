// Step 02.5: a type-only file passes; the plain test target skips coverage.
import { done, ok } from "./lib.ts";
import { coverageCopy, lineOf, make, put, pureSource } from "./lib-g1.ts";

const dir = coverageCopy(["src/zz/types.ts", "src/zz/a.ts"]);
put(dir, "src/zz/types.ts", "export type Seat = { id: string; count: number };\n");
put(dir, "src/zz/a.ts", pureSource("a", 10));
put(dir, "src/zz/a.test.ts", 'import { test } from "bun:test";\nimport { a } from "./a.ts";\ntest("a", () => { a(); });\n');
const cov = make(dir, ["test-coverage"]);
const t = lineOf(cov.out, "src/zz/types.ts");
ok(t !== undefined && /^ok/.test(t.line.trim()) && !/FAIL/.test(t.line), `the type-only file shows that it passes: ${t?.line}\n${cov.out}`);
ok(cov.code === 0, `the command exits 0 (got ${cov.code}): ${cov.out}`);

// A small project: the unit tests of this checkout are removed, so only the project's own tests run.
Bun.spawnSync(["sh", "-c", "find src scripts tests -name '*.test.ts' -not -path 'src/zz/*' -delete"], { cwd: dir });
// One listed file under 90%: `make test` still passes and shows no coverage.
put(dir, "src/zz/a.ts", `${pureSource("a", 10)}export function unused() {\n\tconst a = 1;\n\tconst b = 2;\n\tconst c = 3;\n\tconst d = 4;\n\treturn a + b + c + d;\n}\n`);
const low = make(dir, ["test-coverage"]);
ok(low.code !== 0, "the listed file is now under 90% for the gate");
const test = make(dir, ["test"]);
ok(test.code === 0, `make test passes (got ${test.code}): ${test.out.slice(-1500)}`);
ok(!/\d+\.\d%\s+src\/|% Lines|All files/.test(test.out) && !/FAIL\s+\d/.test(test.out), "make test shows no coverage line and no coverage failure");
done();
