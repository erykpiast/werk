import { done, ok } from "./t9-lib.ts";
import { put, sh } from "./t9-a-lib.ts";
import { gateCopy, pureSource, testSource } from "./t9-b-lib.ts";

const d = gateCopy(["src/cov/r.ts", "src/cov/b.ts"]);
put(d, "src/cov/r.ts", pureSource(5)); // its own test file does not exist
put(d, "src/cov/b.ts", pureSource(10, "g"));
put(d, "src/cov/b.test.ts", testSource("b", 10, "g"));
const r = sh(["make", "test-coverage"], d);
const line = r.out.split("\n").find((l) => l.includes("src/cov/r.ts")) ?? "";
ok(/\b0(\.0)?%/.test(line), `the line for R shows 0%: ${line}`);
ok(line.includes("src/cov/r.test.ts"), `the line names the missing test file: ${line}`);
ok(r.code !== 0, `exit code is not 0, got ${r.code}`);
done();
