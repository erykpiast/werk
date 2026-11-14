import { rmSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { check, clone, finish, run } from "./m01-lib";

const dir = clone();
const make = (t: string) => run(dir, ["make", t]);
const first = make("lint");
console.log("first lint:", first.code, first.all.slice(0, 300));
const lint = make("lint");
const tc = make("typecheck");
const test = make("test");
for (const [n, r] of [["lint", lint], ["typecheck", tc], ["test", test]] as const) {
	check(r.code === 0, `make ${n} passes on a fresh tree: ${r.all.slice(-300)}`);
	check(!/bun install|Checked \d+ install|packages installed|Resolving/.test(r.all), `second run of make ${n} does not install again: ${r.all.slice(0, 200)}`);
}
const probe = join(dir, "hd-probe.ts");
writeFileSync(probe, 'export const hdValue: number = "text";\n');
let r = make("typecheck");
check(r.code !== 0 && r.all.includes("hd-probe.ts") && /error TS\d+|not assignable/.test(r.all), `typecheck fails naming file and error: ${r.all.slice(-300)}`);
writeFileSync(probe, "export const hdAny = (x: any) => x;\n");
const t2 = make("typecheck");
const l2 = make("lint");
check(t2.code !== 0 || l2.code !== 0, `typecheck or lint fails on any (typecheck ${t2.code}, lint ${l2.code})`);
writeFileSync(probe, "const hdC = 1;\nhdC = 2;\nexport { hdC };\n");
r = make("lint");
check(r.code !== 0 && /lint\/[a-zA-Z]+\/[a-zA-Z]+/.test(r.all), `lint fails naming the rule: ${r.all.slice(0, 400)}`);
rmSync(probe, { force: true });
writeFileSync(join(dir, "hd-probe.e2e.ts"), 'throw new Error("HD-E2E-LOADED");\nexport {};\n');
const t4 = make("test");
check(!t4.all.includes("HD-E2E-LOADED") && !t4.all.includes("hd-probe.e2e"), "unit runner does not load the .e2e.ts file");
check(t4.code === 0, `unit test run still passes: ${t4.all.slice(-300)}`);
finish();
