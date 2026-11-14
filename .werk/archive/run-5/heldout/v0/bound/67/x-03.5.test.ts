import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Script } from "../tests/fake-agent/agent";
import { launchEnv, writeScript } from "../tests/support/fake-script";
import { withProject } from "../tests/support/fixture";

test("an edit outside the start folder fails the launch and writes nothing", async () => {
	await withProject(({ dir }) => {
		const start = join(dir, "start");
		mkdirSync(start);
		const outside = mkdtempSync(join(tmpdir(), "werk-heldout-outside-"));
		symlinkSync(outside, join(start, "link"));
		const scripts: Script[] = [
			{ roles: { builder: { replies: [[{ edit: { path: "ok.txt", content: "x" } }, { edit: { path: join("..", "escaped.txt"), content: "x" } }]] } } },
			{ roles: { builder: { replies: [[{ edit: { path: "link/escaped.txt", content: "x" } }, { edit: { path: "ok.txt", content: "x" } }]] } } },
		];
		for (const script of scripts) {
			const scriptPath = writeScript(dir, script);
			// A fresh record per script, so the launch count starts at one.
			Bun.spawnSync(["rm", "-f", `${scriptPath}.launches.jsonl`]);
			const run = Bun.spawnSync(["claude", "--print"], {
				cwd: start,
				env: launchEnv(scriptPath, "builder"),
				stdin: Buffer.from('{"type":"user","message":{"role":"user","content":"go"}}\n'),
				stderr: "pipe",
			});
			expect(run.exitCode).not.toBe(0);
			expect(existsSync(join(dir, "escaped.txt"))).toBe(false);
			expect(readdirSync(outside)).toEqual([]);
			expect(existsSync(join(start, "ok.txt"))).toBe(false);
		}
	});
});
