// Step 01.3: the checks pass on a fresh tree and fail on planted errors.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { done, ok } from "./lib.ts";
import { make, makeCopy, put } from "./lib-g1.ts";

const dir = makeCopy();
for (const t of ["lint", "typecheck", "test"]) {
	const r = make(dir, [t]);
	ok(r.code === 0, `make ${t} passes on a fresh tree: ${r.out.slice(-1500)}`);
	if (t !== "lint") continue;
	const again = make(dir, [t]);
	ok(!/bun install/.test(again.out), `the second run does not install the locked packages again: ${again.out}`);
}

const planted = "src/zz-planted.ts";
// A type error.
put(dir, planted, 'export const n: number = "text";\n');
let r = make(dir, ["typecheck"]);
ok(r.code !== 0 && r.out.includes("zz-planted.ts") && /TS2322|not assignable/.test(r.out), `typecheck names the file and the error: ${r.out}`);

// A use of `any`.
put(dir, planted, "export const f = (x: any) => x;\n");
const t1 = make(dir, ["typecheck"]);
const l1 = make(dir, ["lint"]);
ok(t1.code !== 0 || l1.code !== 0, `typecheck or lint fails on any: ${t1.out} ${l1.out}`);

// A lint error.
put(dir, planted, "export function g() {\n\tdebugger;\n}\n");
r = make(dir, ["lint"]);
ok(r.code !== 0 && /noDebugger/.test(r.out), `lint names the rule: ${r.out}`);
rmSync(join(dir, planted));

// A browser test file is not loaded by the unit runner.
put(dir, "src/zz-flow.e2e.ts", 'throw new Error("loaded by the unit runner");\n');
r = make(dir, ["test"]);
ok(r.code === 0, `make test still passes: ${r.out.slice(-1500)}`);
ok(!r.out.includes("loaded by the unit runner") && !r.out.includes("zz-flow"), "the unit runner does not load the .e2e.ts file");
done();
