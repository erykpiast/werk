import { expect, test } from "bun:test";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Script } from "../../tests/fake-agent/agent";
import { launchEnv, readRecord, writeScript } from "../../tests/support/fake-script";
import { withProject } from "../../tests/support/fixture";

test("a plain agent launch plays the scripted reply and records its role", async () => {
	await withProject(({ dir }) => {
		const script: Script = {
			roles: {
				builder: {
					replies: [[{ event: { type: "output", text: "scripted" } }, { edit: { path: "hello.txt", content: "hi" } }]],
				},
			},
		};
		const scriptPath = writeScript(dir, script);
		const cwd = join(dir, "work");
		mkdirSync(cwd);
		const run = Bun.spawnSync(["claude", "--print", "--flag"], {
			cwd,
			env: launchEnv(scriptPath, "builder"),
			stdin: Buffer.from('{"type":"user","message":{"role":"user","content":"go"}}\n'),
			stdout: "pipe",
			stderr: "pipe",
		});
		expect(run.exitCode, run.stderr.toString()).toBe(0);
		expect(run.stdout.toString()).toContain('{"type":"output","text":"scripted"}');
		expect(existsSync(join(cwd, "hello.txt"))).toBe(true);
		const launches = readRecord(scriptPath).filter((e) => e.kind === "launch");
		expect(launches).toHaveLength(1);
		expect(launches[0]).toMatchObject({ role: "builder", args: ["--print", "--flag"] });
	});
});
