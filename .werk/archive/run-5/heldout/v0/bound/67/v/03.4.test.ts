import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recordText } from "./lib-g2.ts";

test("each launch plays the next reply; a launch past the last fails", () => {
	const dir = mkdtempSync(join(tmpdir(), "werk-heldout-g2-"));
	const script = join(dir, "script.json");
	writeFileSync(
		script,
		JSON.stringify({ roles: { grader: { replies: [[{ event: { type: "output", text: "first" } }], [{ event: { type: "output", text: "second" } }]] } } }),
	);
	const go = () =>
		Bun.spawnSync(["claude", "--print"], {
			env: { ...(process.env as Record<string, string>), WERK_FAKE_SCRIPT: script, WERK_AGENT_ROLE: "grader" },
			stdin: Buffer.from('{"type":"user","message":{"role":"user","content":"go"}}\n'),
			stdout: "pipe",
			stderr: "pipe",
		});
	const a = go();
	expect(a.stdout.toString()).toContain("first");
	const b = go();
	expect(b.stdout.toString()).toContain("second");
	expect(b.stdout.toString()).not.toContain("first");
	const c = go();
	expect(c.exitCode).not.toBe(0);
	expect(c.stderr.toString()).toMatch(/2 replies/);
	const launches = recordText(dir, script)
		.split("\n")
		.filter(Boolean)
		.map((l) => JSON.parse(l))
		.filter((e) => e.kind === "launch" && e.role === "grader");
	expect(launches).toHaveLength(3);
});
