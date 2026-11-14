// 02.4: a caller's test does not cover a file with no own test.
import { all, check, coverProject, finish, make, pure } from "./bb-A-lib.ts";

const files = {
	"src/bbcov/bbpk.ts": pure("bbpk"), // no own test
	"src/bbcov/bbpr.ts": `import { bbpk } from "./bbpk.ts";\nexport function bbpr(x: number): number {\n\treturn bbpk(x) + 0;\n}\n`,
	// the test of R calls every line of K
	"src/bbcov/bbpr.test.ts": `import { expect, test } from "bun:test";\nimport { bbpk } from "./bbpk.ts";\nimport { bbpr } from "./bbpr.ts";\ntest("r", () => {\n\texpect([bbpr(1), bbpr(2), bbpr(3), bbpr(4)]).toEqual([1, 2, 3, 0]);\n\texpect([bbpk(1), bbpk(2), bbpk(3), bbpk(4)]).toEqual([1, 2, 3, 0]);\n});\n`,
};
const d = coverProject(files, ["src/bbcov/bbpk.ts", "src/bbcov/bbpr.ts"]);
const r = make(d, ["test-coverage"], undefined, 600000);
const t = all(r);
const lr = t.split("\n").find((l) => l.includes("bbpr.ts")) ?? "";
const lk = t.split("\n").find((l) => l.includes("bbpk.ts")) ?? "";
check(Number(lr.match(/(\d+(?:\.\d+)?)%/)?.[1]) === 100, `line for R does not show 100%: ${lr || t}`);
check(/\b0(\.0)?%/.test(lk), `line for K does not show 0%: ${lk || t}`);
check(lk.includes("bbpk.test.ts"), `line for K does not name the missing test file: ${lk}`);
check(r.code !== 0, `make test-coverage exited ${r.code}, not non-zero`);
finish();
