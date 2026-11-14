import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("an edit that leads outside the project fails the launch and writes nothing", () => {
	const parent = mkdtempSync(join(tmpdir(), "werk-heldout-g2-"));
	const proj = join(parent, "proj");
	const outside = join(parent, "outside");
	mkdirSync(proj);
	mkdirSync(outside);
	symlinkSync(outside, join(proj, "link"));
	const launch = (name: string, path: string) => {
		const script = join(parent, `${name}.json`);
		writeFileSync(
			script,
			JSON.stringify({
				roles: { builder: { replies: [[{ edit: { path: `inside-${name}.txt`, content: "in" } }, { edit: { path, content: "out" } }]] } },
			}),
		);
		return Bun.spawnSync(["claude", "--print"], {
			cwd: proj,
			env: { ...(process.env as Record<string, string>), WERK_FAKE_SCRIPT: script, WERK_AGENT_ROLE: "builder" },
			stdin: Buffer.from('{"type":"user","message":{"role":"user","content":"go"}}\n'),
			stdout: "pipe",
			stderr: "pipe",
		});
	};
	const a = launch("dots", "../escape.txt");
	expect(a.exitCode).not.toBe(0);
	const b = launch("link", "link/escape.txt");
	expect(b.exitCode).not.toBe(0);
	expect(existsSync(join(parent, "escape.txt"))).toBe(false);
	expect(existsSync(join(outside, "escape.txt"))).toBe(false);
	expect(existsSync(join(proj, "inside-dots.txt"))).toBe(false);
	expect(existsSync(join(proj, "inside-link.txt"))).toBe(false);
});
