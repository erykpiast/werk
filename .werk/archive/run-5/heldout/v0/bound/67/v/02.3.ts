// Step 02.3: a pure file with no own test file fails at 0% and names the missing test file.
import { done, ok } from "./lib.ts";
import { coverageCopy, lineOf, make, put, pureSource } from "./lib-g1.ts";

const dir = coverageCopy(["src/zz/r.ts"]);
put(dir, "src/zz/r.ts", pureSource("r", 5));
const r = make(dir, ["test-coverage"]);
const l = lineOf(r.out, "src/zz/r.ts");
ok(l !== undefined && l.percent === 0, `the line for R shows 0%: ${l?.line}\n${r.out}`);
ok(l !== undefined && l.line.includes("src/zz/r.test.ts"), `the line names the missing test file: ${l?.line}`);
ok(r.code !== 0, `the command exits non-zero (got ${r.code})`);
done();
