// Step 02.4: the test of R calls every line of K, and K still shows 0%.
import { done, ok } from "./lib.ts";
import { coverageCopy, lineOf, make, put, pureSource } from "./lib-g1.ts";

const dir = coverageCopy(["src/zz/k.ts", "src/zz/r.ts"]);
put(dir, "src/zz/k.ts", pureSource("k", 5));
put(dir, "src/zz/r.ts", 'import { k } from "./k.ts";\nexport function r() {\n\treturn k();\n}\n');
put(dir, "src/zz/r.test.ts", 'import { expect, test } from "bun:test";\nimport { r } from "./r.ts";\ntest("r", () => { expect(r()).toBe(0); });\n');
const out = make(dir, ["test-coverage"]);
const lr = lineOf(out.out, "src/zz/r.ts");
const lk = lineOf(out.out, "src/zz/k.ts");
ok(lr !== undefined && lr.percent === 100, `the line for R shows 100%: ${lr?.line}\n${out.out}`);
ok(lk !== undefined && lk.percent === 0 && lk.line.includes("src/zz/k.test.ts"), `the line for K shows 0% and names its missing test file: ${lk?.line}`);
ok(out.code !== 0, `the command exits non-zero (got ${out.code})`);
done();
