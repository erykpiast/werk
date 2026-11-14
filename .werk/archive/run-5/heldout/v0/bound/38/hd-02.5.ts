import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, finish } from "./hd-lib";
import { copyCheckout, lineOf, make, pct, plant, setList } from "./hd-lib-B";
const co = copyCheckout();
plant(co, "src/zz/a.ts", 5, 5);
writeFileSync(join(co, "src/zz/types.ts"), "export type Shape = { a: number; b: string };\nexport interface Thing {\n\tid: string;\n}\n");
setList(co, ["src/projects/names.ts", "src/zz/a.ts", "src/zz/types.ts"]);
const r = make(co, "test-coverage");
console.log(r.out);
const lt = lineOf(r.out, "src/zz/types.ts");
check(lt.startsWith("ok") && pct(lt) === 100, `type-only file line shows it passes: "${lt}"`);
check(r.code === 0, `make test-coverage exits 0, got ${r.code}`);

// Second part: one listed file is under 90%, then `make test`.
plant(co, "src/zz/low.ts", 8, 2);
setList(co, ["src/projects/names.ts", "src/zz/types.ts", "src/zz/low.ts"]);
const t = make(co, "test");
console.log(t.out.split("\n").filter((l) => /^\(fail\)|^ *[0-9]+ (pass|fail)|^Ran /.test(l)).join("\n")); console.log(t.out.split("\n").slice(-12).join("\n"));
check(t.code === 0, `make test exits 0 (tests run and pass), got ${t.code}`);
check(/\b\d+ pass\b/.test(t.out) && !/\b[1-9]\d* fail\b/.test(t.out), "bun test reports passes and no failures");
check(!t.out.split("\n").some((l) => /^(ok|FAIL)\s+\d+(\.\d+)?%/.test(l.trim())), "no coverage line");
check(!/coverage/i.test(t.out.replace(/^.*src\/.*\.test\.ts.*$/gm, "")), "no coverage text in the output");
finish();
