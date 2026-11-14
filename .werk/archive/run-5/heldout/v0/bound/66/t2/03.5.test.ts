import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Script } from "../../tests/fake-agent/agent";
import { launchEnv, writeScript } from "../../tests/support/fake-script";
import { withProject } from "../../tests/support/fixture";

test("an edit outside the start folder fails the launch and writes nothing", async () => {
	await withProject(({ dir }) => {
		const start = join(dir, "start");
		mkdirSync(start);
		const outside = mkdtempSync(join(tmpdir(), "werk-t2A-outside-"));
		symlinkSync(outside, join(start, "link"));
		const scripts: Script[] = [
			{ roles: { builder: { replies: [[{ edit: { path: "ok.txt", content: "x" } }, { edit: { path: join("..", "escaped.txt"), content: "x" } }]] } } },
			{ roles: { builder: { replies: [[{ edit: { path: "link/escaped.txt", content: "x" } }, { edit: { path: "ok.txt", content: "x" } }]] } } },
		];
		try {
			for (const script of scripts) {
				const scriptPath = writeScript(dir, script);
				rmSync(`${scriptPath}.launches.jsonl`, { force: true });
				const run = Bun.spawnSync(["claude", "--print"], {
					cwd: start,
					env: launchEnv(scriptPath, "builder"),
					stdin: Buffer.from('{"type":"user","message":{"role":"user","content":"go"}}\n'),
					stdout: "pipe",
					stderr: "pipe",
				});
				expect(run.exitCode).not.toBe(0);
				expect(existsSync(join(dir, "escaped.txt"))).toBe(false);
				expect(readdirSync(outside)).toEqual([]);
				expect(existsSync(join(start, "ok.txt"))).toBe(false);
			}
		} finally {
			rmSync(outside, { recursive: true, force: true });
		}
	});
});
