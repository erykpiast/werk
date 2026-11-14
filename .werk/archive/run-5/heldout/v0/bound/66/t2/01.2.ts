import { chmodSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check, finish } from "./lib.ts";
import { drop, run, scratch } from "./lib-A.ts";

const d = scratch();
const pinned = (await Bun.file(join(d, ".bun-version")).text()).trim();
// A stub bun that reports a different version and records any other call (lint, test, install).
const stubDir = mkdtempSync(join(tmpdir(), "werk-t2A-stub-"));
const calls = join(stubDir, "calls.txt");
const stub = join(stubDir, "bun");
writeFileSync(stub, `#!/bin/sh\nif [ "$1" = "--version" ]; then echo 0.0.1; exit 0; fi\necho "$@" >> "${calls}"\nexit 0\n`);
chmodSync(stub, 0o755);
const env = { PATH: `${stubDir}:${process.env.PATH}` };
// A stale stamp must not hide an install.
Bun.spawnSync(["rm", "-f", join(d, "node_modules/.install-stamp")]);
for (const t of [[], ["lint"], ["test"]]) {
	const r = run(["make", ...t], d, env);
	const name = `make ${t.join(" ")}`.trim();
	check(r.code !== 0, `${name} stops with an error (exit ${r.code}): ${r.out}`);
	check(r.out.includes("0.0.1"), `${name} shows the installed version: ${r.out}`);
	check(r.out.includes(pinned), `${name} shows the pinned version: ${r.out}`);
	check(/install/i.test(r.out) && /bun\.sh\/install/.test(r.out), `${name} shows how to install the pinned version: ${r.out}`);
}
check(!existsSync(calls), `no lint, test or install ran; stub saw: ${existsSync(calls) ? await Bun.file(calls).text() : ""}`);
check(!existsSync(join(d, "node_modules/.install-stamp")), "no package install happened");

// Install the pinned version (simulated): the stub reports the pinned version and records calls.
writeFileSync(stub, `#!/bin/sh\nif [ "$1" = "--version" ]; then echo ${pinned}; exit 0; fi\necho "$@" >> "${calls}"\nexit 0\n`);
const ok = run(["make", "lint"], d, env);
const seen = existsSync(calls) ? await Bun.file(calls).text() : "";
check(ok.code === 0, `make lint passes with the pinned version: ${ok.out}`);
check(/run lint/.test(seen), `make lint runs the lint check; stub saw: ${seen}`);
drop(d);
drop(stubDir);
finish();
