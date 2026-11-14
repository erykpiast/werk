import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { check, clone, fakeBun, finish, run } from "./m01-lib";

const dir = clone();
const pinned = readFileSync(join(dir, ".bun-version"), "utf8").trim();
const fake = fakeBun("9.9.9");
const env = { PATH: `${fake.bin}:${process.env.PATH}` };
for (const t of [[], ["lint"], ["test"]]) {
	const n = `make ${t.join(" ")}`.trim();
	const r = run(dir, ["make", ...t], env);
	console.log(`--- ${n} (exit ${r.code})\n${r.all}`);
	check(r.code !== 0, `${n} stops with an error`);
	check(r.all.includes("9.9.9") && r.all.includes(pinned), `${n} shows installed 9.9.9 and pinned ${pinned}`);
	check(/install/i.test(r.all) && r.all.includes(`bun-v${pinned}`), `${n} shows how to install the pinned version`);
}
check(!existsSync(fake.marker), "no lint, test or install ran");
check(!existsSync(join(dir, "node_modules")), "no packages installed");

// Pinned version: the real bun runs the lint check.
const real = run(dir, ["bun", "--version"]).out.trim();
check(real === pinned, `real bun ${real} equals pinned ${pinned}`);
const r2 = run(dir, ["make", "lint"]);
console.log(r2.all);
check(r2.code === 0 && /Checked \d+ file/.test(r2.all), "make lint runs the lint check with the pinned bun");
finish();
