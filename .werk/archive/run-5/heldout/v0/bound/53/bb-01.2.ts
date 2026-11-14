// 01.2: a wrong Bun version stops every target; with the pinned Bun, `make lint` runs the lint check.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { all, bunShim, calls, check, copyCheckout, finish, make } from "./bb-A-lib.ts";

const d = copyCheckout();
const pinned = readFileSync(join(d, ".bun-version"), "utf8").trim();
check(pinned !== "", "the version file is empty");
const wrong = pinned === "0.0.1" ? "0.0.2" : "0.0.1";
const fake = bunShim(wrong);
for (const target of [[], ["lint"], ["test"]]) {
	const name = `make ${target.join(" ")}`.trim();
	const r = make(d, target, fake.bin, 60000);
	const t = all(r);
	check(r.code !== 0, `${name} did not stop with an error (exit ${r.code})`);
	check(t.includes(wrong), `${name}: error does not show the installed version ${wrong}: ${t}`);
	check(t.includes(pinned), `${name}: error does not show the pinned version ${pinned}: ${t}`);
	check(/install/i.test(t) && /bun\.sh|bun-v|curl|brew|npm/i.test(t), `${name}: error does not show how to install the pinned version: ${t}`);
}
const ran = calls(fake.log).filter((c) => c !== "--version");
check(ran.length === 0, `bun ran something else than --version: ${ran.join(" | ")}`);

// With the pinned Bun (the real one, which must equal the pin), `make lint` runs the lint check.
const real = bunShim();
const ok = make(d, ["lint"], real.bin, 600000);
const okText = all(ok);
const c = calls(real.log);
check(ok.code === 0, `make lint with the pinned Bun failed (exit ${ok.code}): ${okText.slice(-800)}`);
check(c.some((x) => x.startsWith("run lint")), `make lint did not run the lint script: ${c.join(" | ")}`);
finish();
