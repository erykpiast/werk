// Helpers of group A (steps 01.x): a copy of the checkout without .git, .werk-heldout and test-results.
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dir, "..");
export const tmp = (p = "hd-A-") => realpathSync(mkdtempSync(join(tmpdir(), p)));

/** Copy of the checkout in a new folder; node_modules is a clone-copy (real folder), git init is run. */
export function checkoutCopy(withModules = true): string {
	const dir = join(tmp(), "clone");
	mkdirSync(dir);
	for (const name of readdirSync(root, { withFileTypes: true })) {
		const n = name.name;
		if ([".git", ".werk-heldout", "test-results", "playwright-report", "dist"].includes(n)) continue;
		if (n === "node_modules" && !withModules) continue;
		execFileSync("cp", ["-cRpL", join(root, n), join(dir, n)]);
	}
	execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
	execFileSync("git", ["-c", "user.email=t@e.x", "-c", "user.name=t", "add", "-A"], { cwd: dir });
	execFileSync("git", ["-c", "user.email=t@e.x", "-c", "user.name=t", "commit", "-qm", "first"], { cwd: dir });
	return dir;
}

export function run(cwd: string, cmd: string[], env: Record<string, string> = {}, ms = 120000) {
	const r = Bun.spawnSync(cmd, { cwd, env: { ...process.env, CI: "true", ...env } as Record<string, string>, stdout: "pipe", stderr: "pipe", timeout: ms });
	const out = r.stdout.toString();
	const err = r.stderr.toString();
	return { code: r.exitCode ?? -1, out, err, all: out + err };
}

/** A folder with a fake `bun` that reports `version` and records every other call in `marker`. */
export function fakeBun(version: string): { bin: string; marker: string } {
	const bin = tmp("hd-A-fakebun-");
	const marker = join(bin, "marker");
	writeFileSync(join(bin, "bun"), `#!/bin/sh\nif [ "$1" = "--version" ]; then echo ${version}; exit 0; fi\necho "$@" >> "${marker}"\nexit 0\n`);
	chmodSync(join(bin, "bun"), 0o755);
	return { bin, marker };
}

export { spawn };
