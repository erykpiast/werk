import { check, finish } from "./hd-lib";
import { copyCheckout, lineOf, make, pct, plant, setList } from "./hd-lib-B";
const co = copyCheckout();
plant(co, "src/zz/low.ts", 8, 2); // 9 of 15 lines = 60%
const list = ["src/projects/names.ts", "src/zz/low.ts", "src/pipelog/ignore.ts"];
setList(co, list);
const r = make(co, "test-coverage");
console.log(r.out);
const low = lineOf(r.out, "src/zz/low.ts");
check(low !== "" && Math.abs(pct(low) - 60) < 0.05, `line for the 60% file shows 60%: "${low}"`);
for (const f of ["src/projects/names.ts", "src/pipelog/ignore.ts"]) {
	const l = lineOf(r.out, f);
	check(l !== "" && pct(l) >= 90, `other file ${f} still shows its coverage: "${l}"`);
}
check(r.code !== 0, `exit code non-zero, got ${r.code}`);
finish();
