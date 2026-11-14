import { rmSync } from "node:fs";
import { join } from "node:path";
import { check, finish } from "./hd-lib";
import { copyCheckout, lineOf, make, pct, plant, setList } from "./hd-lib-B";
const co = copyCheckout();
plant(co, "src/zz/r.ts", 5, 5);
rmSync(join(co, "src/zz/r.test.ts")); // the own test file is deleted
setList(co, ["src/projects/names.ts", "src/zz/r.ts"]);
const r = make(co, "test-coverage");
console.log(r.out);
const l = lineOf(r.out, "src/zz/r.ts");
check(l !== "" && pct(l) === 0, `R shows 0%: "${l}"`);
check(l.includes("src/zz/r.test.ts"), `line names the missing test file src/zz/r.test.ts: "${l}"`);
check(r.code !== 0, `exit code non-zero, got ${r.code}`);
finish();
