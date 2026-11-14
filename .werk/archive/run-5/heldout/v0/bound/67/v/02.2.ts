// Step 02.2: a pure file at 60% fails the gate; the other file still shows its coverage.
import { done, ok } from "./lib.ts";
import { coverageCopy, lineOf, make, put } from "./lib-g1.ts";

const dir = coverageCopy(["src/zz/low.ts", "src/zz/full.ts"]);
// Ten executable lines: six run through `used`, four sit in `unused`.
const low = "export function used() {\n\tconst a = 1;\n\tconst b = 2;\n\tconst c = 3;\n\tconst d = 4;\n\treturn a + b + c + d;\n}\nexport function unused() {\n\tconst a = 1;\n\tconst b = 2;\n\tconst c = 3;\n\treturn a + b + c;\n}\n";
put(dir, "src/zz/low.ts", low);
put(dir, "src/zz/low.test.ts", 'import { test } from "bun:test";\nimport { used } from "./low.ts";\ntest("low", () => { used(); });\n');
put(dir, "src/zz/full.ts", "export function full() {\n\tconst a = 1;\n\treturn a;\n}\n");
put(dir, "src/zz/full.test.ts", 'import { test } from "bun:test";\nimport { full } from "./full.ts";\ntest("full", () => { full(); });\n');
const r = make(dir, ["test-coverage"]);
const l = lineOf(r.out, "src/zz/low.ts");
ok(l !== undefined && Math.abs(l.percent - 60) < 0.5, `a line names the pure file with 60% coverage: ${l?.line}\n${r.out}`);
const f = lineOf(r.out, "src/zz/full.ts");
ok(f !== undefined && f.percent === 100, `the other file shows its own coverage: ${f?.line}`);
ok(r.code !== 0, `the command exits non-zero (got ${r.code})`);
done();
