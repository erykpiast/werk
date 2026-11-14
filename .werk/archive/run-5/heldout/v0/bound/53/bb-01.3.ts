// 01.3: checks pass on a fresh tree and fail on planted errors.
import { join } from "node:path";
import { all, bunShim, calls, check, copyCheckout, finish, make, put } from "./bb-A-lib.ts";

const d = copyCheckout();
const shim = bunShim(); // logs the calls of make, then runs the real Bun
const installs = () => calls(shim.log).filter((c) => c.startsWith("install")).length;
const mk = (t: string) => make(d, [t], shim.bin, 900000);

const first: Record<string, ReturnType<typeof mk>> = {};
for (const t of ["lint", "typecheck", "test"]) {
	first[t] = mk(t);
	check(first[t]!.code === 0, `make ${t} failed on a fresh tree: ${all(first[t]!).slice(-1500)}`);
}
const afterFirst = installs();
for (const t of ["lint", "typecheck", "test"]) {
	const r = mk(t);
	check(r.code === 0, `second make ${t} failed: ${all(r).slice(-800)}`);
}
check(installs() === afterFirst, `a second run installed the locked packages again (${installs() - afterFirst} more install calls)`);
console.error(`install calls: first round ${afterFirst}, total ${installs()}`);

const rel = "src/bbplant.ts";
// type error
put(d, rel, 'export const planted: number = "not a number";\n');
let r = mk("typecheck");
let t = all(r);
check(r.code !== 0, "make typecheck passed with a type error");
check(t.includes("bbplant.ts"), `typecheck output does not name the file: ${t.slice(0, 600)}`);
check(/TS\d+|not assignable/.test(t), `typecheck output does not name the error: ${t.slice(0, 600)}`);

// any
put(d, rel, "export function planted(x: any): any {\n\treturn x;\n}\n");
const ty = mk("typecheck");
const li = mk("lint");
check(ty.code !== 0 || li.code !== 0, `neither typecheck nor lint failed on the use of any: ${all(ty).slice(-300)} ${all(li).slice(-300)}`);

// lint error (a debugger statement; valid TypeScript)
put(d, rel, "export function planted(): void {\n\tdebugger;\n}\n");
r = mk("lint");
t = all(r);
check(r.code !== 0, "make lint passed with a lint error");
check(/lint\/\w+\/\w+/.test(t), `lint output does not name the rule: ${t.slice(0, 600)}`);
check(t.includes("bbplant.ts"), `lint output does not name the file: ${t.slice(0, 600)}`);

// an .e2e.ts file is not loaded by the unit runner
put(d, rel, "export const ok = 1;\n");
put(d, "tests/bbmarker.e2e.ts", `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(join(d, "LOADED.txt"))}, "loaded");\nthrow new Error("e2e file loaded by the unit runner");\n`);
r = mk("test");
check(r.code === 0, `make test failed with an .e2e.ts file present: ${all(r).slice(-800)}`);
check(!(await Bun.file(join(d, "LOADED.txt")).exists()), "the unit runner loaded the .e2e.ts file");
finish();
