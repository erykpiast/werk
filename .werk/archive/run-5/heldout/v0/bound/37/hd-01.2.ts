import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, finish, need } from "./hd-lib";
import { checkoutCopy, fakeBun, run } from "./hd-lib-A";

const dir = checkoutCopy(false); // no node_modules: any install would be visible
const pinned = readFileSync(join(dir, ".bun-version"), "utf8").trim();
const fake = fakeBun("9.9.9");
const env = { PATH: `${fake.bin}:${process.env.PATH}` };
for (const target of [[], ["lint"], ["test"]]) {
	const name = `make ${target.join(" ")}`.trim();
	const r = run(dir, ["make", ...target], env);
	console.log(`--- ${name} (exit ${r.code})\n${r.all}`);
	check(r.code !== 0, `${name} stops with an error`);
	check(r.all.includes("9.9.9") && r.all.includes(pinned), `${name} shows installed 9.9.9 and pinned ${pinned}`);
	check(/install/i.test(r.all) && r.all.includes(`bun-v${pinned}`), `${name} shows how to install the pinned version`);
}
check(!existsSync(fake.marker), `no bun command ran (lint, test or install): ${existsSync(fake.marker) ? readFileSync(fake.marker, "utf8") : ""}`);
check(!existsSync(join(dir, "node_modules")), "no packages were installed");

// Pinned version installed: the real bun. A copy with node_modules runs the lint check.
const dir2 = checkoutCopy(true);
const real = run(dir2, ["bun", "--version"]).out.trim();
need(real === pinned, `real bun is ${real}, pinned is ${pinned}`);
const r2 = run(dir2, ["make", "lint"]);
console.log(r2.all);
check(r2.code === 0 && /Checked \d+ file/.test(r2.all), "make lint runs the lint check with the pinned bun");
finish();
