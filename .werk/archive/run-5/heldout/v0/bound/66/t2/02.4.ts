import { check, finish } from "./lib.ts";
import { coverageProject, drop02, lineOf, makeIn, pureSource } from "./lib-A02.ts";
// K has no own test. R has its own test at 100%, and that test calls every line of K.
const rSource = `import { kHit, kMiss } from "./k.ts";\nexport function rRun(): number {\n\treturn kHit(1) + kMiss(1);\n}\n`;
const rTest = `import { expect, test } from "bun:test";\nimport { rRun } from "./r.ts";\ntest("r", () => {\n\texpect(rRun()).toBeGreaterThan(0);\n});\n`;
const d = coverageProject(
	{ "src/k.ts": pureSource("k", 6, 4), "src/r.ts": rSource, "src/r.test.ts": rTest },
	["src/k.ts", "src/r.ts"],
);
const r = makeIn(d, "test-coverage");
const rl = lineOf(r.out, "src/r.ts");
check(rl && /\b100\.0%/.test(rl), `line for R shows 100%: ${r.out}`);
const kl = lineOf(r.out, "src/k.ts");
check(kl && /\b0\.0%/.test(kl), `line for K shows 0%: ${r.out}`);
check(kl && kl.includes("src/k.test.ts"), `line for K names the missing test file: ${kl}`);
check(r.code !== 0, `exit code is non-zero, got ${r.code}`);
drop02(d);
finish();
