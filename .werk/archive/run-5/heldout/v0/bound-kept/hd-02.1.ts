import { check, finish, need } from "./hd-lib";
import { copyCheckout, lineOf, make, pct, plant, setList } from "./hd-lib-B";
const co = copyCheckout();
plant(co, "src/zz/a.ts", 8, 8);
plant(co, "src/zz/b.ts", 5, 5);
const list = ["src/projects/names.ts", "src/zz/a.ts", "src/zz/b.ts"];
setList(co, list);
const r = make(co, "test-coverage");
console.log(r.out);
for (const f of list) {
	const l = lineOf(r.out, f);
	check(l !== "", `a coverage line for ${f}`);
	check(pct(l) >= 90, `${f} at or above 90%: "${l}"`);
}
const lines = r.out.split("\n").filter((l) => /^(ok|FAIL)\s+\d/.test(l.trim()));
check(lines.length === list.length, `one line per listed file (${lines.length} lines)`);
check(!r.out.split("\n").some((l) => /^FAIL/.test(l.trim())), "no FAIL line");
check(r.code === 0, `exit code 0, got ${r.code}`);
finish();
