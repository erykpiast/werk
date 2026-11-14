import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, finish } from "./lib.ts";
import { drop, run, scratch } from "./lib-A.ts";

// A fresh clone: no install stamp, so the first target installs once.
const d = scratch({ stamp: false });
const first: Record<string, string> = {};
for (const t of ["lint", "typecheck", "test"]) {
	const r = run(["make", t], d);
	first[t] = r.out;
	check(r.code === 0, `make ${t} passes: ${r.out.slice(-1500)}`);
	if (t !== "lint") check(!/bun install/.test(r.out), `make ${t} ran the install again: ${r.out.slice(0, 600)}`);
}
check(/bun install/.test(first.lint ?? ""), "the first make lint installs the locked packages once");
const again = run(["make", "lint"], d);
check(!/bun install/.test(again.out), `second make lint installs again: ${again.out}`);

const f = join(d, "src/planted-t2.ts");
writeFileSync(f, 'export const planted: number = "text";\n');
let r = run(["make", "typecheck"], d);
check(r.code !== 0 && r.out.includes("planted-t2.ts") && /error/i.test(r.out), `type error is named: ${r.out}`);

writeFileSync(f, "export const planted = (v: any) => v;\n");
const a = run(["make", "typecheck"], d);
const b = run(["make", "lint"], d);
check(a.code !== 0 || b.code !== 0, `any is rejected by typecheck or lint: ${a.out} ${b.out}`);

writeFileSync(f, "debugger;\nexport const planted = 1;\n");
r = run(["make", "lint"], d);
check(r.code !== 0 && /lint\/[a-zA-Z]+\/[a-zA-Z]+/.test(r.out), `lint failure names the rule: ${r.out}`);
rmSync(f);

writeFileSync(join(d, "src/planted-t2.e2e.ts"), 'throw new Error("LOADED-BY-UNIT-RUNNER");\n');
r = run(["make", "test"], d);
check(r.code === 0, `make test passes with an e2e file: ${r.out.slice(-1500)}`);
check(!r.out.includes("LOADED-BY-UNIT-RUNNER") && !/planted-t2\.e2e/.test(r.out), "unit runner loaded the e2e file");
drop(d);
finish();
