import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchEnv, writeScript } from "../tests/support/fake-script";
import { withProject } from "../tests/support/fixture";

test("an edit that leads outside the start folder, also through a link, fails and writes nothing", async () => {
	await withProject(({ dir }) => {
		const outside = realpathSync(mkdtempSync(join(tmpdir(), "t9-outside-")));
		const start = join(dir, "work");
		mkdirSync(start);
		symlinkSync(outside, join(start, "link"));
		const cases: [string, string][] = [
			["direct", join("..", "..", `t9-escape-${process.pid}.txt`)],
			["link", join("link", "escape.txt")],
		];
		for (const [name, path] of cases) {
			const sub = join(dir, `script-${name}`);
			mkdirSync(sub);
			const scriptPath = writeScript(sub, {
				roles: { builder: { replies: [[{ edit: { path: "inside.txt", content: "ok" } }, { edit: { path, content: "bad" } }]] } },
			});
			const r = Bun.spawnSync(["claude", "--print"], { cwd: start, env: launchEnv(scriptPath, "builder"), stdin: Buffer.from("{}\n"), stdout: "pipe", stderr: "pipe" });
			expect(r.exitCode, name).not.toBe(0);
			expect(existsSync(join(outside, "escape.txt")), name).toBe(false);
			expect(existsSync(join(dir, "..", `t9-escape-${process.pid}.txt`)), name).toBe(false);
			expect(existsSync(join(start, "inside.txt")), `${name}: no file of that reply inside`).toBe(false);
		}
	});
});
