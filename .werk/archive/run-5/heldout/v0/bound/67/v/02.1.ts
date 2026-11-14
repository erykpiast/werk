// Step 02.1: every listed pure file at or above 90% passes the gate.
import { done, ok } from "./lib.ts";
import { coverageCopy, lineOf, make, put, pureSource } from "./lib-g1.ts";

const files = ["src/zz/a.ts", "src/zz/b.ts"];
const dir = coverageCopy(files);
put(dir, "src/zz/a.ts", pureSource("a", 10));
put(dir, "src/zz/a.test.ts", 'import { test } from "bun:test";\nimport { a } from "./a.ts";\ntest("a", () => { a(); });\n');
put(dir, "src/zz/b.ts", pureSource("b", 10));
put(dir, "src/zz/b.test.ts", 'import { test } from "bun:test";\nimport { b } from "./b.ts";\ntest("b", () => { b(); });\n');
const r = make(dir, ["test-coverage"]);
ok(r.code === 0, `make test-coverage exits 0 (got ${r.code}): ${r.out}`);
for (const f of files) {
	const l = lineOf(r.out, f);
	ok(l !== undefined, `one line for ${f}: ${r.out}`);
	ok(l !== undefined && l.percent >= 90, `${f} shows 90% or more: ${l?.line}`);
}
ok(r.out.split("\n").filter((l) => /\d+\.\d%/.test(l)).length === files.length, `one line for each listed file only: ${r.out}`);
done();
