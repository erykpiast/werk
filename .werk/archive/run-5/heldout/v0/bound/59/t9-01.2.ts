import { chmodSync, existsSync, readFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { done, ok, tmp } from "./t9-lib.ts";
import { repoCopy, sh } from "./t9-a-lib.ts";

const d = repoCopy();
const pinned = readFileSync(join(d, ".bun-version"), "utf8").trim();
// A stand-in Bun of another version: it answers `--version` and writes down any other call.
const fakeDir = tmp();
const calls = join(fakeDir, "calls.txt");
const fake = join(fakeDir, "bun");
await Bun.write(fake, `#!/bin/sh\nif [ "$1" = "--version" ]; then echo 1.0.0; exit 0; fi\necho "$@" >> "${calls}"\nexit 0\n`);
chmodSync(fake, 0o755);
const path = `${fakeDir}${delimiter}${process.env.PATH}`;

for (const target of [[], ["lint"], ["test"]]) {
	const name = `make ${target.join(" ")}`.trim();
	const r = sh(["make", ...target], d, { PATH: path });
	ok(r.code !== 0, `${name} stops with an error, got exit ${r.code}`);
	ok(r.out.includes("1.0.0"), `${name} shows the installed version: ${r.out}`);
	ok(r.out.includes(pinned), `${name} shows the pinned version: ${r.out}`);
	ok(/install/i.test(r.out) && r.out.includes(`bun-v${pinned}`), `${name} shows how to install the pinned version: ${r.out}`);
}
ok(!existsSync(calls), `no lint, test or install ran: ${existsSync(calls) ? readFileSync(calls, "utf8") : ""}`);

// The pinned version is back: lint runs.
const lint = sh(["make", "lint"], d);
ok(lint.code === 0 && /biome check/.test(lint.out), `make lint runs the lint check with the pinned Bun: ${lint.out}`);
done();
