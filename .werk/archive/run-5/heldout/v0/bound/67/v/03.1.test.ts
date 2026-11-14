import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recordText } from "./lib-g2.ts";

test("a plain launch plays the scripted reply and records the role", () => {
	const dir = mkdtempSync(join(tmpdir(), "werk-heldout-g2-"));
	const cwd = join(dir, "proj");
	mkdirSync(cwd);
	const script = join(dir, "script.json");
	writeFileSync(
		script,
		JSON.stringify({
			roles: { builder: { replies: [[{ event: { type: "output", text: "scripted line" } }, { edit: { path: "hello.txt", content: "hi" } }]] } },
		}),
	);
	const r = Bun.spawnSync(["claude", "--print", "--flag"], {
		cwd,
		env: { ...(process.env as Record<string, string>), WERK_FAKE_SCRIPT: script, WERK_AGENT_ROLE: "builder" },
		stdin: Buffer.from('{"type":"user","message":{"role":"user","content":"go"}}\n'),
		stdout: "pipe",
		stderr: "pipe",
	});
	expect(r.exitCode).toBe(0);
	expect(r.stdout.toString()).toContain("scripted line");
	expect(existsSync(join(cwd, "hello.txt"))).toBe(true);
	const launches = recordText(dir, script)
		.split("\n")
		.filter(Boolean)
		.map((l) => JSON.parse(l))
		.filter((e) => e.kind === "launch");
	expect(launches).toHaveLength(1);
	expect(launches[0].role).toBe("builder");
	expect(launches[0].args).toEqual(["--print", "--flag"]);
});
