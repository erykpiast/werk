import { expect, test } from "bun:test";
import { existsSync, mkdirSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { launch, projectCopy, writeScript } from "./h03-lib.ts";

test("03.5 an edit that leads outside the start folder fails the launch and writes nothing", async () => {
	const dir = projectCopy();
	const outside = join(dirname(dir), "outside");
	mkdirSync(outside);
	symlinkSync(outside, join(dir, "link"));
	const ok = { type: "edit", path: "inside.txt", content: "x" };
	const a = writeScript(dir, { builder: { replies: [[ok, { type: "edit", path: "../escaped.txt", content: "x" }]] } });
	const ra = await launch(dir, { WERK_FAKE_SCRIPT: a, WERK_AGENT_ROLE: "builder" });
	expect(ra.code).not.toBe(0);
	const b = writeScript(dir, { builder: { replies: [[ok, { type: "edit", path: "link/escaped.txt", content: "x" }]] } });
	const rb = await launch(dir, { WERK_FAKE_SCRIPT: b, WERK_AGENT_ROLE: "builder" });
	expect(rb.code).not.toBe(0);
	expect(existsSync(join(dirname(dir), "escaped.txt"))).toBe(false);
	expect(existsSync(join(outside, "escaped.txt"))).toBe(false);
	expect(existsSync(join(dir, "inside.txt"))).toBe(false);
});
