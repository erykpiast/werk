import { done, ok } from "./t9-lib.ts";
import { put, sh } from "./t9-a-lib.ts";
import { gateCopy, pureSource, testSource } from "./t9-b-lib.ts";

const d = gateCopy(["src/cov/a.ts", "src/cov/b.ts"]);
// Eight functions: 15 lines, 9 of them run by two calls (60%).
put(d, "src/cov/a.ts", pureSource(8));
put(d, "src/cov/a.test.ts", testSource("a", 2));
put(d, "src/cov/b.ts", pureSource(10, "g"));
put(d, "src/cov/b.test.ts", testSource("b", 10, "g"));
const r = sh(["make", "test-coverage"], d);
ok(/60(\.0)?%\s+src\/cov\/a\.ts/.test(r.out), `a line names src/cov/a.ts with 60%:\n${r.out}`);
ok(/100(\.0)?%\s+src\/cov\/b\.ts/.test(r.out), `the other file still shows its own coverage:\n${r.out}`);
ok(r.code !== 0, `exit code is not 0, got ${r.code}`);
done();
