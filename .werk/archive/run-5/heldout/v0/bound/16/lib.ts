import { cpSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dir, "..");

export function scratch(): string {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-")));
	cpSync(root, dir, {
		recursive: true,
		filter: (src) =>
			!src.startsWith(join(root, ".git") + "/") &&
			src !== join(root, ".git") &&
			!src.startsWith(join(root, ".werk-heldout")),
	});
	Bun.spawnSync(["git", "init", "-q"], { cwd: dir });
	return dir;
}

export function run(cmd: string[], cwd: string, env: Record<string, string> = {}, stdin?: string) {
	const p = Bun.spawnSync(cmd, {
		cwd,
		env: { ...process.env, ...env },
		stdout: "pipe",
		stderr: "pipe",
		stdin: stdin === undefined ? undefined : Buffer.from(stdin),
		timeout: 240000,
	});
	return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() };
}

export function check(ok: boolean, msg: string) {
	if (!ok) {
		console.error("FAIL: " + msg);
		process.exit(1);
	}
}
