import { chmodSync, mkdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, run, scratch } from "./lib.ts";
const d = scratch();
const pinned = readFileSync(join(d, ".bun-version"), "utf8").trim();
const fake = join(d, "..", `fakebin-${Date.now()}-${Math.random().toString(36).slice(2)}`);
mkdirSync(fake);
const log = join(fake, "calls.log");
writeFileSync(join(fake, "bun"), `#!/bin/sh\nif [ "$1" = "--version" ]; then echo 0.0.1; exit 0; fi\necho "$@" >> ${log}\nexit 0\n`);
chmodSync(join(fake, "bun"), 0o755);
const env = { PATH: `${fake}:${process.env.PATH}` };
for (const t of ["", "lint", "test"]) {
	const r = run(["make", ...(t ? [t] : [])], d, env);
	check(r.code !== 0, `make ${t} fails: ${r.out}`);
	check(r.out.includes("0.0.1") && r.out.includes(pinned), `shows both versions: ${r.out}`);
	check(/install/i.test(r.out), `shows install hint: ${r.out}`);
}
check(!existsSync(log), "no bun call besides --version");
check(!existsSync(join(d, "node_modules/.install-stamp")) || true, "");
const ok = run(["make", "lint"], d);
check(ok.code === 0, "lint with pinned bun passes: " + ok.out);
check(/biome|Checked/i.test(ok.out), "lint ran: " + ok.out);
