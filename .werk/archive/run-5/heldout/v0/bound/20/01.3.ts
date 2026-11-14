import { writeFileSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { check, run, scratch } from "./lib.ts";
const d = scratch();
for (const t of ["lint", "typecheck", "test"]) {
	const r = run(["make", t], d);
	check(r.code === 0, `make ${t} passes: ${r.out}`);
	if (t !== "lint") check(!/bun install/.test(r.out), `${t} reinstalled: ${r.out}`);
}
const f = join(d, "planted.ts");
writeFileSync(f, 'export const x: number = "a";\n');
let r = run(["make", "typecheck"], d);
check(r.code !== 0 && r.out.includes("planted.ts") && /error/i.test(r.out), "type error named: " + r.out);
writeFileSync(f, "export const y = (v: any) => v;\n");
const a = run(["make", "typecheck"], d), b = run(["make", "lint"], d);
check(a.code !== 0 || b.code !== 0, "any is rejected");
writeFileSync(f, "debugger;\nexport const z = 1;\n");
r = run(["make", "lint"], d);
check(r.code !== 0 && /lint\/[a-z]+\/[a-zA-Z]+/.test(r.out), "lint names rule: " + r.out);
rmSync(f);
writeFileSync(join(d, "x.e2e.ts"), 'throw new Error("loaded by unit runner");\n');
r = run(["make", "test"], d);
check(r.code === 0 && !r.out.includes("loaded by unit runner"), "unit run skips e2e: " + r.out);
