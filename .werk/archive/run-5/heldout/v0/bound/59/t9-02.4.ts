import { done, ok } from "./t9-lib.ts";
import { put, sh } from "./t9-a-lib.ts";
import { gateCopy, pureSource } from "./t9-b-lib.ts";

const d = gateCopy(["src/cov/k.ts", "src/cov/r.ts"]);
put(d, "src/cov/k.ts", pureSource(5, "k")); // no own test file
// R is at 100% on its own test, and the test of R calls every line of K.
put(d, "src/cov/r.ts", `import { k1, k2, k3, k4, k5 } from "./k.ts";\nexport function r(): number {\n\treturn k1() + k2() + k3() + k4() + k5();\n}\n`);
put(d, "src/cov/r.test.ts", `import { expect, test } from "bun:test";\nimport { r } from "./r.ts";\n\ntest("r", () => {\n\texpect(r()).toBe(15);\n});\n`);
const r = sh(["make", "test-coverage"], d);
ok(/100(\.0)?%\s+src\/cov\/r\.ts/.test(r.out), `R shows 100%:\n${r.out}`);
const k = r.out.split("\n").find((l) => l.includes("src/cov/k.ts")) ?? "";
ok(/\b0(\.0)?%/.test(k) && k.includes("src/cov/k.test.ts"), `K shows 0% and names its missing test file: ${k}`);
ok(r.code !== 0, `exit code is not 0, got ${r.code}`);
done();
