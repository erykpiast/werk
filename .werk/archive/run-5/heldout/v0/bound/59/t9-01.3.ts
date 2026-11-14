import { rmSync } from "node:fs";
import { join } from "node:path";
import { done, ok } from "./t9-lib.ts";
import { put, repoCopy, sh } from "./t9-a-lib.ts";

const d = repoCopy();
const lint = sh(["make", "lint"], d);
const type = sh(["make", "typecheck"], d);
const test = sh(["make", "test"], d);
ok(lint.code === 0, `make lint passes: ${lint.out}`);
ok(type.code === 0, `make typecheck passes: ${type.out}`);
ok(test.code === 0, `make test passes: ${test.out.slice(-1500)}`);
for (const [n, r] of [["lint", lint], ["typecheck", type], ["test", test]] as const) {
	ok(!/bun install/.test(r.out), `make ${n} on the second use of the install does not install packages: ${r.out.slice(0, 300)}`);
}

// A type error.
put(d, "src/planted.ts", 'export const planted: number = "text";\n');
let r = sh(["make", "typecheck"], d);
ok(r.code !== 0 && r.out.includes("src/planted.ts") && /TS\d+/.test(r.out), `typecheck fails and names file and error: ${r.out}`);

// The type error goes; a use of `any` comes.
put(d, "src/planted.ts", "export const planted: any = 1;\n");
const t2 = sh(["make", "typecheck"], d);
const l2 = sh(["make", "lint"], d);
ok(t2.code !== 0 || l2.code !== 0, `typecheck or lint fails on any: ${t2.out} ${l2.out}`);

// A lint error: a debugger statement, which is correctly typed and formatted.
put(d, "src/planted.ts", "export function planted() {\n\tdebugger;\n}\n");
r = sh(["make", "lint"], d);
ok(r.code !== 0 && /lint\/\w+\/\w+/.test(r.out), `lint fails and names the rule: ${r.out}`);
rmSync(join(d, "src/planted.ts"));

// An end-to-end file is not loaded by the unit runner.
put(d, "src/planted.e2e.ts", 'throw new Error("e2e file was loaded by the unit runner");\n');
r = sh(["make", "test"], d);
ok(r.code === 0 && !/was loaded by the unit runner/.test(r.out), `unit run skips .e2e.ts and passes: ${r.out.slice(-1500)}`);
done();
