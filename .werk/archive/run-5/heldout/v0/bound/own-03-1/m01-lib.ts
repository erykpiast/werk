import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dir, "..");
let failed = false;
export const check = (ok: boolean, msg: string) => {
	console.log(`${ok ? "ok  " : "FAIL"} ${msg}`);
	if (!ok) failed = true;
};
export const finish = () => process.exit(failed ? 1 : 0);

export const run = (cwd: string, cmd: string[], env: Record<string, string> = {}) => {
	const r = spawnSync(cmd[0] as string, cmd.slice(1), { cwd, encoding: "utf8", env: { ...process.env, CI: "true", ...env }, timeout: 500000 });
	return { code: r.status ?? -1, all: `${r.stdout}${r.stderr}`, out: r.stdout };
};

// A clone of the checkout's tracked and new files (no node_modules, no .werk-heldout) in a fresh folder.
export const clone = () => {
	const dir = mkdtempSync(join(tmpdir(), "b01-"));
	const files = run(root, ["git", "ls-files", "--cached", "--others", "--exclude-standard"]).out.split("\n").filter((f) => f && !f.startsWith(".werk-heldout/"));
	for (const f of files) {
		mkdirSync(join(dir, f, ".."), { recursive: true });
		cpSync(join(root, f), join(dir, f));
	}
	run(dir, ["git", "init", "-q"]);
	return dir;
};

// A bun that reports another version and records every other call.
export const fakeBun = (version: string) => {
	const d = mkdtempSync(join(tmpdir(), "b01-fake-"));
	const marker = join(d, "marker");
	const p = join(d, "bun");
	writeFileSync(p, `#!/bin/sh\nif [ "$1" = "--version" ]; then echo ${version}; exit 0; fi\necho "$@" >> "${marker}"\nexit 0\n`);
	chmodSync(p, 0o755);
	return { bin: d, marker };
};
