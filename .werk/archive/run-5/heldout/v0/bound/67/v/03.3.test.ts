import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recordText } from "./lib-g2.ts";

const launch = (env: Record<string, string>) => {
	const base = { ...(process.env as Record<string, string>) };
	delete base.WERK_FAKE_SCRIPT;
	delete base.WERK_AGENT_ROLE;
	return Bun.spawnSync(["claude", "--print"], {
		env: { ...base, ...env },
		stdin: Buffer.from('{"type":"user","message":{"role":"user","content":"go"}}\n'),
		stdout: "pipe",
		stderr: "pipe",
	});
};

test("no script: non-zero exit and the error names the script", () => {
	const r = launch({ WERK_AGENT_ROLE: "builder" });
	expect(r.exitCode).not.toBe(0);
	expect(r.stderr.toString().toLowerCase()).toContain("script");
});

test("a script but no role: non-zero exit, the error names the role, nothing recorded as played", () => {
	const dir = mkdtempSync(join(tmpdir(), "werk-heldout-g2-"));
	const script = join(dir, "script.json");
	writeFileSync(script, JSON.stringify({ roles: { builder: { replies: [[{ event: { type: "output", text: "x" } }]] } } }));
	const r = launch({ WERK_FAKE_SCRIPT: script });
	expect(r.exitCode).not.toBe(0);
	expect(r.stderr.toString().toLowerCase()).toContain("role");
	expect(r.stdout.toString()).not.toContain('"output"');
	expect(recordText(dir, script)).not.toContain("launch");
});
