import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, finish } from "./hd-lib";
import { copyCheckout, lineOf, make, pct, plant, setList } from "./hd-lib-B";
const co = copyCheckout();
plant(co, "src/zz/k.ts", 5, null); // K: no own test
plant(co, "src/zz/r.ts", 3, 3); // R: own test, 100%
// R's test also calls every line of K.
writeFileSync(
	join(co, "src/zz/r.test.ts"),
	`import { test } from "bun:test";\nimport { f0, f1, f2 } from "./r.ts";\nimport { f0 as k0, f1 as k1, f2 as k2, f3 as k3, f4 as k4 } from "./k.ts";\ntest("r", () => { f0(1); f1(1); f2(1); k0(1); k1(1); k2(1); k3(1); k4(1); });\n`,
);
setList(co, ["src/zz/r.ts", "src/zz/k.ts"]);
const r = make(co, "test-coverage");
console.log(r.out);
const lr = lineOf(r.out, "src/zz/r.ts");
const lk = lineOf(r.out, "src/zz/k.ts");
check(lr !== "" && pct(lr) === 100, `R shows 100%: "${lr}"`);
check(lk !== "" && pct(lk) === 0, `K shows 0%: "${lk}"`);
check(lk.includes("src/zz/k.test.ts"), `K line names missing src/zz/k.test.ts: "${lk}"`);
check(r.code !== 0, `exit code non-zero, got ${r.code}`);
finish();
