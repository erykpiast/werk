import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");

test("three tests share a process; the failing one leaves no project folder", () => {
	const out = mkdtempSync(join(tmpdir(), "werk-t2A-"));
	const dirFile = join(out, "dir.txt");
	try {
		const run = Bun.spawnSync(["bun", "test", "./.werk-heldout/t2/03.6.inner.ts"], {
			cwd: root,
			env: { ...process.env, T2A_DIR_FILE: dirFile, CI: "true" },
			stdout: "pipe",
			stderr: "pipe",
		});
		const text = run.stdout.toString() + run.stderr.toString();
		expect(text, text).toContain("SERVER-TEST-REACHED");
		expect(text).toMatch(/\(pass\) server reaches a local server/);
		expect(text).toMatch(/\(pass\) component renders a button/);
		expect(text).toMatch(/\(fail\) third test/);
		expect(text).toContain("deliberate failure of the third test");
		expect(run.exitCode).not.toBe(0);
		const dir = readFileSync(dirFile, "utf8");
		expect(existsSync(dir)).toBe(false);
	} finally {
		rmSync(out, { recursive: true, force: true });
	}
});
