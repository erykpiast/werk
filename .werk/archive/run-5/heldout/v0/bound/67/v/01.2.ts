// Step 01.2: a Bun version other than the pinned one stops every target; the pinned one runs lint.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { done, ok } from "./lib.ts";
import { loggingBun, make, makeCopy, read } from "./lib-g1.ts";

const dir = makeCopy();
const real = (Bun.version as string).trim();
const pinned = read(dir, ".bun-version").trim();
// The installed Bun is the real one; the version file pins another version.
const other = real === "1.0.0" ? "1.0.1" : "1.0.0";
writeFileSync(join(dir, ".bun-version"), `${other}\n`);
const { bin, log } = loggingBun();

for (const args of [[], ["lint"], ["test"]]) {
	const r = make(dir, args, bin);
	const name = `make ${args.join(" ")}`.trim();
	ok(r.code !== 0, `${name} stops with an error (exit ${r.code})`);
	ok(r.out.includes(real), `${name} shows the installed version ${real}: ${r.out}`);
	ok(r.out.includes(other), `${name} shows the pinned version ${other}: ${r.out}`);
	ok(/install/i.test(r.out) && /bun\.sh\/install/.test(r.out), `${name} shows how to install the pinned version: ${r.out}`);
	ok(!/biome|bun test|bun install/.test(r.out.replace(/Install the pinned version:.*/g, "")), `${name} ran no lint, test or install: ${r.out}`);
}
const logged = (await Bun.file(log).text()).split("\n").filter(Boolean);
ok(logged.every((l) => l.trim() === "--version"), `the only Bun call is the version query: ${JSON.stringify(logged)}`);

// Pin the installed version and run lint again.
writeFileSync(join(dir, ".bun-version"), `${real}\n`);
const lint = make(dir, ["lint"], bin);
const after = (await Bun.file(log).text()).split("\n").filter(Boolean);
ok(after.some((l) => l.trim() === "run lint"), `make lint runs the lint check: ${JSON.stringify(after)}`);
ok(lint.code === 0, `make lint passes on a clean tree: ${lint.out}`);
void pinned;
done();
